export interface TranscriptSegment {
  speaker?: string;
  speaker_id?: string;
  speakerId?: string;
  speaker_name?: string;
  speakerName?: string;
  speaker_label?: string;
  speaker_tag?: string | number;
  speaker_index?: string | number;
  speaker_idx?: string | number;
  spk?: string | number;
  speaker_color?: string;
  speakerColor?: string;
  start?: number | string;
  end?: number | string;
  start_time?: number | string;
  end_time?: number | string;
  startTime?: number | string;
  endTime?: number | string;
  begin?: number | string;
  offset?: number | string;
  text?: string;
  content?: string;
  sentence?: string;
  transcript?: string;
  word?: string;
  token?: string;
  value?: string;
  words?: Array<Record<string, unknown> | string>;
  tokens?: Array<Record<string, unknown> | string>;
  alternatives?: Array<Record<string, unknown> | string>;
}

export interface ParsedTranscript {
  segments: TranscriptSegment[];
  text: string;
}

export interface SpeakerProfile {
  id: string;
  name: string;
  color: string;
  segmentCount: number;
  totalDuration: number | null;
}

export const SPEAKER_COLORS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#F97316',
];

const parseTimeToSeconds = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      return numeric;
    }

    const parts = trimmed.split(':').map((part) => Number(part));
    if (parts.every((part) => Number.isFinite(part))) {
      if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
      if (parts.length === 2) {
        return parts[0] * 60 + parts[1];
      }
    }
  }

  return null;
};

const normalizeJsonCandidate = (candidate: string) => {
  let normalized = candidate
    .replace(/^\uFEFF/, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .trim();

  normalized = normalized
    .replace(/([{,]\s*)'([^']+?)'\s*:/g, '$1"$2":')
    .replace(/:\s*'([^']*?)'/g, ':"$1"')
    .replace(/\bNone\b/g, 'null')
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false');

  return normalized;
};

const collectJsonCandidates = (source: string) => {
  const candidates: string[] = [];
  const trimmed = source.trim();
  const fenceMatch = source.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    candidates.push(fenceMatch[1]);
  }
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
    || (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    candidates.push(trimmed);
  }
  const firstBrace = source.indexOf('{');
  const lastBrace = source.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(source.slice(firstBrace, lastBrace + 1));
  }
  const firstBracket = source.indexOf('[');
  const lastBracket = source.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(source.slice(firstBracket, lastBracket + 1));
  }
  return Array.from(new Set(candidates));
};

const splitJsonObjects = (source: string) => {
  const blocks: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let stringChar = '';
  let escape = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (inString) {
      if (char === stringChar) {
        inString = false;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      stringChar = char;
      continue;
    }
    if (char === '{' || char === '[') {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }
    if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        blocks.push(source.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return blocks;
};

const parseJsonValue = (source: string, depth = 0): any | null => {
  const candidates = collectJsonCandidates(source);
  for (const candidate of candidates) {
    const normalized = normalizeJsonCandidate(candidate);
    try {
      const parsed = JSON.parse(normalized);
      if (typeof parsed === 'string' && depth < 2) {
        const nested = parseJsonValue(parsed, depth + 1);
        return nested ?? parsed;
      }
      return parsed;
    } catch (error) {
      continue;
    }
  }
  return null;
};

const extractTextValue = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((item) => extractTextValue(item)).filter(Boolean);
    return parts.join(' ').trim();
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const direct = record.text ?? record.content ?? record.sentence ?? record.transcript;
    const token = record.word ?? record.token ?? record.value;
    const nested = direct ?? token;
    if (typeof nested === 'string') return nested;
    if (Array.isArray(record.alternatives)) {
      return extractTextValue(record.alternatives[0]);
    }
    if (Array.isArray(record.words)) {
      return extractTextValue(record.words);
    }
    if (Array.isArray(record.tokens)) {
      return extractTextValue(record.tokens);
    }
  }
  return '';
};

const extractSegments = (parsed: any): TranscriptSegment[] => {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.segments)) return parsed.segments;
  if (Array.isArray(parsed?.results)) return parsed.results;
  if (Array.isArray(parsed?.items)) return parsed.items;
  if (Array.isArray(parsed?.data)) return parsed.data;
  if (Array.isArray(parsed?.utterances)) return parsed.utterances;
  if (Array.isArray(parsed?.transcripts)) return parsed.transcripts;
  if (Array.isArray(parsed?.result?.segments)) return parsed.result.segments;
  if (Array.isArray(parsed?.data?.segments)) return parsed.data.segments;
  if (Array.isArray(parsed?.output?.segments)) return parsed.output.segments;
  if (Array.isArray(parsed?.speaker_segments)) return parsed.speaker_segments;
  if (Array.isArray(parsed?.diarization)) return parsed.diarization;
  if (Array.isArray(parsed?.conversation)) return parsed.conversation;
  if (Array.isArray(parsed?.conversation_list)) return parsed.conversation_list;
  if (Array.isArray(parsed?.conversationList)) return parsed.conversationList;
  if (Array.isArray(parsed?.result?.speaker_segments)) return parsed.result.speaker_segments;
  if (Array.isArray(parsed?.data?.speaker_segments)) return parsed.data.speaker_segments;
  if (Array.isArray(parsed?.output?.speaker_segments)) return parsed.output.speaker_segments;
  if (Array.isArray(parsed?.result?.diarization)) return parsed.result.diarization;
  if (Array.isArray(parsed?.data?.diarization)) return parsed.data.diarization;
  if (Array.isArray(parsed?.output?.diarization)) return parsed.output.diarization;
  if (Array.isArray(parsed?.result?.conversationList)) return parsed.result.conversationList;
  if (Array.isArray(parsed?.data?.conversationList)) return parsed.data.conversationList;
  if (Array.isArray(parsed?.output?.conversationList)) return parsed.output.conversationList;
  if (Array.isArray(parsed?.output?.conversation_list)) return parsed.output.conversation_list;
  if (Array.isArray(parsed?.output?.conversation)) return parsed.output.conversation;
  if (Array.isArray(parsed?.result?.conversation)) return parsed.result.conversation;
  if (Array.isArray(parsed?.data?.conversation)) return parsed.data.conversation;
  if (Array.isArray(parsed?.result?.conversation_list)) return parsed.result.conversation_list;
  if (Array.isArray(parsed?.data?.conversation_list)) return parsed.data.conversation_list;
  if (Array.isArray(parsed?.result?.utterances)) return parsed.result.utterances;
  if (Array.isArray(parsed?.data?.utterances)) return parsed.data.utterances;
  if (Array.isArray(parsed?.output?.utterances)) return parsed.output.utterances;
  return [];
};

export const getSegmentText = (segment: TranscriptSegment | string): string => {
  if (typeof segment === 'string') return segment;
  const candidates = [
    segment.text,
    segment.content,
    segment.sentence,
    segment.transcript,
    segment.word,
    segment.token,
    segment.value,
    segment.words,
    segment.tokens,
    segment.alternatives,
  ];
  for (const candidate of candidates) {
    const text = extractTextValue(candidate);
    if (text) return text;
  }
  return '';
};

export const getSegmentSpeaker = (segment: TranscriptSegment): string | undefined => {
  const candidate =
    segment.speaker ||
    segment.speaker_id ||
    segment.speakerId ||
    segment.speaker_tag ||
    segment.speaker_index ||
    segment.speaker_idx ||
    segment.spk ||
    segment.speaker_label ||
    segment.speakerName ||
    segment.speaker_name;

  if (candidate === undefined || candidate === null) return undefined;
  if (typeof candidate === 'number') return `speaker_${candidate}`;
  if (typeof candidate === 'string') return candidate;
  if (typeof candidate === 'object') {
    const record = candidate as Record<string, unknown>;
    const nested = record.id ?? record.name ?? record.label;
    if (nested) return String(nested);
  }
  return String(candidate);
};

const parseTranscriptJson = (source: string) => {
  const trimmed = source.trim();
  const looksLikeJson =
    trimmed.startsWith('{')
    || trimmed.startsWith('[')
    || trimmed.startsWith('```')
    || trimmed.includes('"segments"')
    || trimmed.includes('"utterances"')
    || trimmed.includes('"conversation"');
  if (!looksLikeJson) {
    return source;
  }
  const parsed = parseJsonValue(source);
  return parsed ?? source;
};

const parseTranscriptFromBlocks = (source: string): ParsedTranscript | null => {
  const blocks = splitJsonObjects(source);
  if (!blocks.length) return null;

  const parsedItems = blocks
    .map((block) => parseJsonValue(block))
    .filter((item) => item !== null);

  if (!parsedItems.length) return null;

  const segments = parsedItems.flatMap((item) => extractSegments(item));
  const textFromSegments = segments
    .map((segment) => getSegmentText(segment))
    .filter(Boolean)
    .join('\n');

  const fallbackText = parsedItems
    .map((item) => extractTextValue(
      item?.text ??
      item?.transcript ??
      item?.content ??
      item?.result?.text ??
      item?.data?.text ??
      item?.result?.transcript ??
      item?.data?.transcript
    ))
    .filter(Boolean)
    .join('\n');

  return {
    segments,
    text: textFromSegments || fallbackText,
  };
};

const extractLooseJsonText = (source: string) => {
  const values: string[] = [];
  const patterns = [
    /"(?:text|content|sentence|transcript)"\s*:\s*"([\s\S]*?)"/g,
    /'(?:text|content|sentence|transcript)'\s*:\s*'([\s\S]*?)'/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const raw = match[1];
      if (!raw) continue;
      const cleaned = raw
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\r/g, '\r')
        .replace(/\\"/g, '"')
        .replace(/\\'/g, "'")
        .replace(/\\\\/g, '\\')
        .trim();
      if (cleaned) values.push(cleaned);
    }
  }

  return values.join('\n').trim();
};

export const getSegmentColor = (segment: TranscriptSegment): string | undefined => {
  return segment.speakerColor || segment.speaker_color;
};

const normalizeTimeValue = (value: unknown): number | null => {
  const parsed = parseTimeToSeconds(value);
  if (parsed !== null) return parsed;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return (
      parseTimeToSeconds(record.seconds) ??
      parseTimeToSeconds(record.time) ??
      parseTimeToSeconds(record.offset) ??
      null
    );
  }
  return null;
};

export const getSegmentTime = (
  segment: TranscriptSegment,
  field: 'start' | 'end'
): number | null => {
  const value = field === 'start'
    ? segment.start ?? segment.start_time ?? segment.startTime ?? segment.begin ?? segment.offset
    : segment.end ?? segment.end_time ?? segment.endTime;
  return normalizeTimeValue(value);
};

export const parseTranscript = (source?: string | null): ParsedTranscript => {
  if (!source) {
    return { segments: [], text: '' };
  }

  try {
    const parsed = parseTranscriptJson(source);
    if (typeof parsed === 'string') {
      const trimmed = parsed.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const multi = parseTranscriptFromBlocks(trimmed);
        if (multi) return multi;
      }
      return { segments: [], text: parsed };
    }

    const segments = extractSegments(parsed);
    const textFromSegments = segments
      .map((segment) => getSegmentText(segment))
      .filter(Boolean)
      .join('\n');

    const fallbackText = extractTextValue(
      parsed?.text ??
      parsed?.transcript ??
      parsed?.content ??
      parsed?.result?.text ??
      parsed?.data?.text ??
      parsed?.result?.transcript ??
      parsed?.data?.transcript
    );

    return {
      segments,
      text: textFromSegments || fallbackText,
    };
  } catch (error) {
    const looseText = extractLooseJsonText(source);
    if (looseText) {
      return { segments: [], text: looseText };
    }
    return { segments: [], text: source };
  }
};

const buildDefaultSpeakerName = (speakerId: string, index: number) => {
  if (!speakerId) return `说话人 ${index + 1}`;
  const match = speakerId.match(/(\d+)/);
  if (match) {
    return `说话人 ${Number(match[1]) + 1}`;
  }
  return speakerId;
};

export const buildSpeakerProfiles = (segments: TranscriptSegment[]): SpeakerProfile[] => {
  const profiles = new Map<string, SpeakerProfile>();
  segments.forEach((segment) => {
    if (typeof segment !== 'object' || segment === null) return;
    const speakerId = getSegmentSpeaker(segment) || 'speaker_0';
    const start = getSegmentTime(segment, 'start');
    const end = getSegmentTime(segment, 'end');
    const duration = start !== null && end !== null && end >= start
      ? end - start
      : null;

    if (!profiles.has(speakerId)) {
      const color = getSegmentColor(segment)
        || SPEAKER_COLORS[profiles.size % SPEAKER_COLORS.length];
      profiles.set(speakerId, {
        id: speakerId,
        name: segment.speakerName || segment.speaker_name || buildDefaultSpeakerName(speakerId, profiles.size),
        color,
        segmentCount: 0,
        totalDuration: null,
      });
    }

    const profile = profiles.get(speakerId);
    if (!profile) return;
    profile.segmentCount += 1;
    if (duration !== null) {
      profile.totalDuration = (profile.totalDuration ?? 0) + duration;
    }
  });

  return Array.from(profiles.values());
};

const replaceSegments = (parsed: any, segments: TranscriptSegment[]) => {
  if (Array.isArray(parsed)) return segments;
  if (Array.isArray(parsed?.segments)) return { ...parsed, segments };
  if (Array.isArray(parsed?.results)) return { ...parsed, results: segments };
  if (Array.isArray(parsed?.items)) return { ...parsed, items: segments };
  if (Array.isArray(parsed?.data)) return { ...parsed, data: segments };
  if (Array.isArray(parsed?.utterances)) return { ...parsed, utterances: segments };
  if (Array.isArray(parsed?.transcripts)) return { ...parsed, transcripts: segments };
  if (Array.isArray(parsed?.conversation)) return { ...parsed, conversation: segments };
  if (Array.isArray(parsed?.conversation_list)) return { ...parsed, conversation_list: segments };
  if (Array.isArray(parsed?.conversationList)) return { ...parsed, conversationList: segments };
  if (Array.isArray(parsed?.speaker_segments)) return { ...parsed, speaker_segments: segments };
  if (Array.isArray(parsed?.diarization)) return { ...parsed, diarization: segments };
  if (Array.isArray(parsed?.result?.conversation)) {
    return { ...parsed, result: { ...parsed.result, conversation: segments } };
  }
  if (Array.isArray(parsed?.data?.conversation)) {
    return { ...parsed, data: { ...parsed.data, conversation: segments } };
  }
  if (Array.isArray(parsed?.result?.conversation_list)) {
    return { ...parsed, result: { ...parsed.result, conversation_list: segments } };
  }
  if (Array.isArray(parsed?.data?.conversation_list)) {
    return { ...parsed, data: { ...parsed.data, conversation_list: segments } };
  }
  return null;
};

export const applySpeakerProfiles = (
  source: string | null | undefined,
  profiles: SpeakerProfile[]
) => {
  if (!source) return source ?? '';

  try {
    const parsed = parseTranscriptJson(source);
    const segments = extractSegments(parsed);
    if (!segments.length) return source;

    const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
    const updatedSegments = segments.map((segment) => {
      if (typeof segment !== 'object' || segment === null) return segment;
      const speakerId = getSegmentSpeaker(segment) || 'speaker_0';
      const profile = profileMap.get(speakerId);
      if (!profile) return segment;
      const updated: Record<string, unknown> = { ...(segment as Record<string, unknown>) };
      updated.speakerName = profile.name;
      updated.speakerColor = profile.color;
      if (
        !('speaker' in updated) &&
        !('speaker_id' in updated) &&
        !('speakerId' in updated) &&
        !('speaker_tag' in updated) &&
        !('speaker_index' in updated) &&
        !('speaker_idx' in updated) &&
        !('spk' in updated)
      ) {
        updated.speaker_id = profile.id;
      }
      return updated;
    });

    const updated = replaceSegments(parsed, updatedSegments);
    if (!updated) return source;
    return JSON.stringify(updated);
  } catch (error) {
    return source;
  }
};

export const applyTranscriptEdits = (
  source: string | null | undefined,
  contents: string[]
) => {
  if (!source) {
    return contents.join('\n');
  }

  try {
    const parsed = parseTranscriptJson(source);
    const segments = extractSegments(parsed);
    if (!segments.length) {
      return contents.join('\n');
    }

    const updatedSegments = segments.map((segment, index) => {
      const content = contents[index] ?? '';
      if (typeof segment === 'string') {
        return content;
      }
      if (!segment || typeof segment !== 'object') {
        return segment;
      }

      const updated: Record<string, unknown> = { ...(segment as Record<string, unknown>) };
      if ('content' in updated) {
        updated.content = content;
      } else if ('text' in updated) {
        updated.text = content;
      } else if ('sentence' in updated) {
        updated.sentence = content;
      } else if ('transcript' in updated) {
        updated.transcript = content;
      } else if ('word' in updated) {
        updated.word = content;
      } else if ('token' in updated) {
        updated.token = content;
      } else if ('value' in updated) {
        updated.value = content;
      } else {
        updated.text = content;
      }
      return updated;
    });

    const updated = replaceSegments(parsed, updatedSegments as TranscriptSegment[]);
    if (!updated) return contents.join('\n');
    return JSON.stringify(updated);
  } catch (error) {
    return contents.join('\n');
  }
};
