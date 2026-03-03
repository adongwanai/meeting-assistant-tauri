import { llmService } from '../services';
import {
  buildSpeakerProfiles,
  getSegmentSpeaker,
  getSegmentText,
  getSegmentTime,
  parseTranscript,
  type TranscriptSegment,
} from './transcript';

export interface SummaryDefaults {
  maxChars: number;
  maxItems: number;
  chunkChars: number;
  overlapItems: number;
  reduceBatchSize: number;
}

export interface SummaryTodo {
  content: string;
  assignee: string;
  done?: boolean;
}

export interface SummaryResult {
  overview: string;
  keyPoints: string[];
  todos: SummaryTodo[];
  raw: string;
}

export interface TranscriptLine {
  speaker: string;
  speakerName: string;
  content: string;
  startTime?: number | null;
  endTime?: number | null;
}

export const summaryDefaults: SummaryDefaults = {
  maxChars: 3600,
  maxItems: 40,
  chunkChars: 2400,
  overlapItems: 2,
  reduceBatchSize: 4,
};

export const parseSummaryResponse = (content: string) => {
  if (!content || typeof content !== 'string') {
    return null;
  }

  const candidates: string[] = [];
  const fenceMatch = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    candidates.push(fenceMatch[1]);
  }

  const trimmed = content.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    candidates.push(trimmed);
  }

  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(content.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    const normalized = candidate
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/([{,]\s*)'([^']+?)'\s*:/g, '$1"$2":')
      .replace(/:\s*'([^']*?)'/g, ':"$1"')
      .replace(/\bNone\b/g, 'null')
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .trim();

    try {
      return JSON.parse(normalized);
    } catch (error) {
      continue;
    }
  }

  return null;
};

export const normalizeSummary = (summary: any, rawContent: string): SummaryResult => {
  if (!summary || typeof summary !== 'object') {
    return {
      overview: rawContent || '',
      keyPoints: [],
      todos: [],
      raw: rawContent || '',
    };
  }

  const keyPoints = Array.isArray(summary.keyPoints)
    ? summary.keyPoints
    : Array.isArray(summary.keypoints)
      ? summary.keypoints
      : Array.isArray(summary.points)
        ? summary.points
        : [];

  const normalizedKeyPoints = keyPoints
    .map((point: any) => (typeof point === 'string' ? point : JSON.stringify(point)))
    .filter((point: string) => point && point.trim().length > 0);

  const todos = Array.isArray(summary.todos)
    ? summary.todos
    : Array.isArray(summary.todo)
      ? summary.todo
      : [];

  const normalizedTodos = todos
    .map((todo: any) => {
      if (typeof todo === 'string') {
        return { content: todo, assignee: '', done: false } as SummaryTodo;
      }
      if (!todo || typeof todo !== 'object') {
        return null;
      }
      const content = todo.content || todo.title || '';
      if (!content) {
        return null;
      }
      return {
        content,
        assignee: todo.assignee || '',
        done: Boolean(todo.done),
      } as SummaryTodo;
    })
    .filter(Boolean) as SummaryTodo[];

  return {
    overview: summary.overview || summary.summary || rawContent || '',
    keyPoints: normalizedKeyPoints,
    todos: normalizedTodos,
    raw: rawContent || '',
  };
};

export const dedupeSummary = (summary: SummaryResult): SummaryResult => {
  if (!summary || typeof summary !== 'object') {
    return summary;
  }

  const uniqueKeyPoints = Array.from(
    new Map(
      (summary.keyPoints || [])
        .map((point) => (point || '').trim())
        .filter(Boolean)
        .map((point) => [point, point])
    ).values()
  );

  const uniqueTodos = Array.from(
    new Map(
      (summary.todos || [])
        .map((todo) => {
          if (!todo || typeof todo !== 'object') {
            return null;
          }
          const content = (todo.content || '').trim();
          if (!content) {
            return null;
          }
          const assignee = (todo.assignee || '').trim();
          return [`${content}::${assignee}`, { content, assignee, done: Boolean(todo.done) }];
        })
        .filter(Boolean) as Array<[string, SummaryTodo]>
    ).values()
  );

  return {
    ...summary,
    keyPoints: uniqueKeyPoints,
    todos: uniqueTodos,
  };
};

const buildTranscriptLinesFromSegments = (segments: TranscriptSegment[]) => {
  if (!segments.length) return [] as TranscriptLine[];
  const profiles = buildSpeakerProfiles(segments);
  const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));

  return segments
    .map((segment) => {
      const content = getSegmentText(segment).trim();
      if (!content) return null;
      const speakerId = getSegmentSpeaker(segment) || 'speaker_0';
      const profile = profileMap.get(speakerId);
      return {
        speaker: speakerId,
        speakerName: profile?.name || speakerId,
        content,
        startTime: getSegmentTime(segment, 'start'),
        endTime: getSegmentTime(segment, 'end'),
      } as TranscriptLine;
    })
    .filter(Boolean) as TranscriptLine[];
};

export const buildTranscriptLines = (transcriptSource: string): TranscriptLine[] => {
  const parsed = parseTranscript(transcriptSource);
  const lines = buildTranscriptLinesFromSegments(parsed.segments);
  if (lines.length) return lines;

  const text = (parsed.text || transcriptSource || '').trim();
  if (!text) return [];

  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((content) => ({
      speaker: 'speaker_0',
      speakerName: '发言人',
      content,
    }));
};

export const transcriptToText = (lines: TranscriptLine[]) =>
  lines.map((line) => `${line.speakerName || line.speaker || '发言人'}: ${line.content}`).join('\n');

export const chunkTranscript = (lines: TranscriptLine[], options: Partial<SummaryDefaults> = {}) => {
  const { chunkChars, overlapItems } = { ...summaryDefaults, ...options };
  const chunks: TranscriptLine[][] = [];
  let currentChunk: TranscriptLine[] = [];
  let currentLength = 0;

  lines.forEach((line) => {
    const lineText = `${line.speakerName || line.speaker || '发言人'}: ${line.content}`;
    const lineLength = lineText.length + 1;

    if (currentChunk.length > 0 && currentLength + lineLength > chunkChars) {
      chunks.push(currentChunk);
      const overlap = Math.max(0, Math.min(overlapItems, currentChunk.length));
      currentChunk = overlap > 0 ? currentChunk.slice(-overlap) : [];
      currentLength = currentChunk.reduce(
        (sum, overlapItem) => sum + `${overlapItem.speakerName || overlapItem.speaker || '发言人'}: ${overlapItem.content}`.length + 1,
        0
      );
    }

    currentChunk.push(line);
    currentLength += lineLength;
  });

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks;
};

const requestSummary = async (prompt: string, systemPrompt: string, llmUrl: string) => {
  const content = await llmService.generateContent(
    `${systemPrompt}\n\n${prompt}`,
    llmUrl
  );
  const parsed = parseSummaryResponse(content);
  return normalizeSummary(parsed, content);
};

export const reduceSummaries = async (
  summaries: SummaryResult[],
  llmUrl: string,
  options: Partial<SummaryDefaults> = {},
  depth = 1
): Promise<SummaryResult> => {
  const summaryOptions = { ...summaryDefaults, ...options };
  const batches: SummaryResult[][] = [];

  for (let i = 0; i < summaries.length; i += summaryOptions.reduceBatchSize) {
    batches.push(summaries.slice(i, i + summaryOptions.reduceBatchSize));
  }

  const reduced: SummaryResult[] = [];
  for (const batch of batches) {
    const payload = batch.map((summary) => ({
      overview: summary.overview || '',
      keyPoints: summary.keyPoints || [],
      todos: summary.todos || [],
    }));

    const prompt = `下面是多个片段的会议摘要JSON数组，请合并为一个整体摘要。\n` +
      `要求：\n1. overview 2-3句话\n2. keyPoints 去重合并（3-6条）\n3. todos 去重合并，保留负责人\n\n` +
      `摘要数组：\n${JSON.stringify(payload)}\n\n` +
      `请只返回JSON：\n{\n  "overview": "会议概述",\n  "keyPoints": ["要点1"],\n  "todos": [{"content": "任务", "assignee": "负责人"}]\n}`;

    const summary = await requestSummary(
      prompt,
      '你是一个专业的会议助理，擅长整合多段会议摘要并去重。',
      llmUrl
    );
    reduced.push(dedupeSummary(summary));
  }

  if (reduced.length === 1) {
    return reduced[0];
  }

  return reduceSummaries(reduced, llmUrl, summaryOptions, depth + 1);
};

export const generateSummaryFromChunks = async (
  lines: TranscriptLine[],
  llmUrl: string,
  options: Partial<SummaryDefaults> = {}
) => {
  const summaryOptions = { ...summaryDefaults, ...options };
  const chunks = chunkTranscript(lines, summaryOptions);
  const chunkSummaries: SummaryResult[] = [];

  for (let index = 0; index < chunks.length; index += 1) {
    const chunkText = transcriptToText(chunks[index]);
    const prompt = `以下是会议内容的第 ${index + 1}/${chunks.length} 部分，请只总结这一部分。\n\n` +
      `请生成摘要，包括：\n1. 会议概述（2-3句话）\n2. 关键要点（3-5个要点，用列表形式）\n3. 待办事项（提取需要完成的任务，格式：[负责人] 任务内容）\n\n` +
      `会议内容：\n${chunkText}\n\n` +
      `请以JSON格式返回：\n{\n  "overview": "会议概述",\n  "keyPoints": ["要点1", "要点2"],\n  "todos": [{"content": "任务", "assignee": "负责人"}]\n}`;

    const summary = await requestSummary(
      prompt,
      '你是一个专业的会议助理，擅长总结会议内容和提取关键信息。',
      llmUrl
    );
    chunkSummaries.push(dedupeSummary(summary));
  }

  if (chunkSummaries.length === 1) {
    return chunkSummaries[0];
  }

  return reduceSummaries(chunkSummaries, llmUrl, summaryOptions);
};

export const generateMeetingSummary = async (
  transcriptSource: string,
  llmUrl: string,
  options: Partial<SummaryDefaults> = {}
) => {
  const summaryOptions = { ...summaryDefaults, ...options };
  const lines = buildTranscriptLines(transcriptSource);
  const text = transcriptToText(lines);
  if (!text.trim()) {
    return {
      overview: '',
      keyPoints: [],
      todos: [],
      raw: '',
    } as SummaryResult;
  }
  const shouldChunk = text.length > summaryOptions.maxChars || lines.length > summaryOptions.maxItems;

  if (shouldChunk) {
    return generateSummaryFromChunks(lines, llmUrl, summaryOptions);
  }

  const prompt = `请为以下会议内容生成摘要，包括：
1. 会议概述（2-3句话）
2. 关键要点（3-5个要点，用列表形式）
3. 待办事项（提取所有需要完成的任务，格式：[负责人] 任务内容）

会议内容：
${text}

请以JSON格式返回，格式如下：
{
    "overview": "会议概述",
    "keyPoints": ["要点1", "要点2", "要点3"],
    "todos": [
        {"content": "任务1", "assignee": "负责人"},
        {"content": "任务2", "assignee": "负责人"}
    ]
}`;

  const summary = await requestSummary(
    prompt,
    '你是一个专业的会议助理，擅长总结会议内容和提取关键信息。',
    llmUrl
  );

  return dedupeSummary(summary);
};
