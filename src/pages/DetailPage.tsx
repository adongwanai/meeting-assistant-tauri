import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { actionService, integrationService, meetingService, settingsService } from '../services';
import { open } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { join } from '@tauri-apps/api/path';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { EmptyState, ProgressBar, Modal, TranscriptDisplay, SpeakerBadge, Tag as TagBadge } from '../components';
import { useMeetingsStore, useTagsStore } from '../store';
import { recommendTags, splitTagName } from '../lib/tagging';
import {
  applySpeakerProfiles,
  applyTranscriptEdits,
  buildSpeakerProfiles,
  getSegmentSpeaker,
  getSegmentText,
  getSegmentTime,
  type SpeakerProfile,
} from '../lib/transcript';
import { buildAutoMeetingTitle, generateMeetingSummary, normalizeSummary, parseSummaryResponse } from '../lib/llmSummary';
import { useParsedTranscript } from '../hooks/useParsedTranscript';
import type { ActionItem } from '../types';
import {
  ArrowLeft,
  Download,
  Trash2,
  Edit2,
  BrainCircuit,
  FileText,
  Tags,
  Clock,
  Sparkles,
  ListChecks,
  Send
} from 'lucide-react';

export default function DetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [meeting, setMeeting] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [generatingKeypoints, setGeneratingKeypoints] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editedTranscript, setEditedTranscript] = useState('');
  const [editSegments, setEditSegments] = useState<Array<{
    id: string;
    speakerName: string;
    speakerColor?: string;
    start: number | null;
    end: number | null;
    content: string;
  }>>([]);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sharingToDingVerse, setSharingToDingVerse] = useState(false);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [speakerProfiles, setSpeakerProfiles] = useState<SpeakerProfile[]>([]);
  const [speakerDialogOpen, setSpeakerDialogOpen] = useState(false);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [speakerNameDraft, setSpeakerNameDraft] = useState('');
  const [speakerSaving, setSpeakerSaving] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleSaving, setTitleSaving] = useState(false);
  const { tags, fetchTags } = useTagsStore();
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const { segments: parsedSegments, text: parsedText } = useParsedTranscript(meeting?.transcript ?? '');
  const displayTranscript = useMemo(
    () => parsedText || meeting?.transcript || '',
    [parsedText, meeting?.transcript]
  );

  const sanitizeFileName = (value: string) => value.replace(/[\\/:*?"<>|]/g, '_');
  const escapeHtml = (value: string) => value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const selectExportFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: '选择导出文件夹',
    });
    if (!selected || Array.isArray(selected)) return null;
    return selected;
  };

  const writeExportFile = async (content: string, fileName: string) => {
    const folderPath = await selectExportFolder();
    if (!folderPath) return null;
    const filePath = await join(folderPath, fileName);
    await writeTextFile(filePath, content);
    return filePath;
  };

  const keypointsList = useMemo(() => {
    if (!meeting?.keypoints) return [] as string[];
    const parsed = parseJsonArray<string>(meeting.keypoints);
    if (parsed) return parsed;
    return meeting.keypoints
      .split('\n')
      .map((line: string) => line.replace(/^[-*\d.\s]+/, '').trim())
      .filter(Boolean);
  }, [meeting?.keypoints]);

  const summaryText = useMemo(() => {
    if (!meeting?.summary) return '';
    const parsed = parseSummaryResponse(meeting.summary);
    if (parsed) {
      const normalized = normalizeSummary(parsed, meeting.summary);
      return normalized.overview || normalized.raw || '';
    }
    return meeting.summary;
  }, [meeting?.summary]);

  const keypointsText = useMemo(() => {
    if (keypointsList.length > 0) return keypointsList.join('\n');
    return meeting?.keypoints || '';
  }, [keypointsList, meeting?.keypoints]);

  const buildMarkdown = (target: any) => `# ${target.title}

## 转录文本
${displayTranscript}

## 全文总结
${summaryText || '暂无'}

## 关键要点
${keypointsText || '暂无'}

## 标签
${target.tags?.length ? target.tags.join(', ') : '暂无'}

创建时间: ${new Date(target.created_at).toLocaleString()}
`;

  const buildHtml = (target: any) => `<!doctype html>
<html lang="zh">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(target.title)}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 24px; line-height: 1.6; }
      h1, h2 { margin-bottom: 12px; }
      .section { margin-bottom: 20px; }
      pre { white-space: pre-wrap; background: #f8f8f8; padding: 12px; border-radius: 8px; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(target.title)}</h1>
    <div class="section">
      <h2>转录文本</h2>
      <pre>${escapeHtml(displayTranscript)}</pre>
    </div>
    <div class="section">
      <h2>全文总结</h2>
      <pre>${escapeHtml(summaryText || '暂无')}</pre>
    </div>
    <div class="section">
      <h2>关键要点</h2>
      <pre>${escapeHtml(keypointsText || '暂无')}</pre>
    </div>
    <div class="section">
      <h2>标签</h2>
      <p>${escapeHtml(target.tags?.length ? target.tags.join(', ') : '暂无')}</p>
    </div>
    <p>创建时间: ${escapeHtml(new Date(target.created_at).toLocaleString())}</p>
  </body>
</html>`;

  const handleExport = async (format: 'markdown' | 'word' | 'pdf') => {
    if (!meeting) return;
    const safeTitle = sanitizeFileName(meeting.title || '会议记录');

    try {
      setExporting(true);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const baseName = `${safeTitle}-${timestamp}`;
      if (format === 'markdown') {
        const filePath = await writeExportFile(buildMarkdown(meeting), `${baseName}.md`);
        if (!filePath) return;
        alert(`已导出 Markdown：${filePath}`);
        setShowExportDialog(false);
        return;
      }

      const htmlContent = buildHtml(meeting);
      if (format === 'word') {
        const filePath = await writeExportFile(htmlContent, `${baseName}.doc`);
        if (!filePath) return;
        alert(`已导出 Word：${filePath}`);
        setShowExportDialog(false);
        return;
      }

      const filePath = await writeExportFile(htmlContent, `${baseName}.html`);
      if (!filePath) return;
      alert(`已导出 HTML：${filePath}`);
      setShowExportDialog(false);
    } catch (error: any) {
      alert('导出失败: ' + error);
    } finally {
      setExporting(false);
    }
  };

  const buildDingVerseContent = (target: any) => {
    const attendees = Array.isArray(target.attendees)
      ? target.attendees
          .map((item: any) => ({
            name: typeof item?.name === 'string' ? item.name.trim() : '',
            email: typeof item?.email === 'string' ? item.email.trim() : '',
          }))
          .filter((item: { name: string; email: string }) => item.name || item.email)
      : [];

    const lines: string[] = [
      `会议标题：${target.title || '未命名会议'}`,
      `创建时间：${new Date(target.created_at).toLocaleString()}`,
      `会议时间：${target.meeting_time || '未提供'}`,
      '',
      '参会人：',
      attendees.length > 0
        ? attendees.map((item: { name: string; email: string }) => `- ${item.name || '未知'} <${item.email || '未提供邮箱'}>`).join('\n')
        : '- 暂无',
      '',
      '会议摘要：',
      summaryText || '暂无',
      '',
      '关键要点：',
      keypointsList.length > 0 ? keypointsList.map((point: string) => `- ${point}`).join('\n') : '- 暂无',
      '',
      '待办事项：',
      actionItems.length > 0
        ? actionItems
            .map((item) => `- ${item.content}${item.assignee ? `（负责人：${item.assignee}）` : ''}`)
            .join('\n')
        : '- 暂无',
    ];

    return lines.join('\n');
  };

  const handleShareToDingVerse = async () => {
    if (!meeting) return;

    try {
      setSharingToDingVerse(true);
      const content = buildDingVerseContent(meeting);
      const result = await integrationService.shareToDingVerse(content, 'Kylin');
      alert(`已发送到 DingVerse，uuid: ${result.uuid}`);
    } catch (error: any) {
      alert('发送到 DingVerse 失败: ' + error);
    } finally {
      setSharingToDingVerse(false);
    }
  };

  function stripCodeFence(content: string) {
    const trimmed = content.trim();
    const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return match ? match[1].trim() : trimmed;
  }

  function parseJsonArray<T>(content: string): T[] | null {
    const sanitized = stripCodeFence(content);
    try {
      const parsed = JSON.parse(sanitized);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch (error) {
      return null;
    }
    return null;
  }

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.max(0, Math.floor(seconds));
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const base = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    return hrs > 0 ? `${hrs.toString().padStart(2, '0')}:${base}` : base;
  };

  const saveMeetingUpdates = async (updates: Partial<typeof meeting>) => {
    if (!meeting) return;
    const nextMeeting = {
      ...meeting,
      ...updates,
      updated_at: new Date().toISOString(),
    };
    await meetingService.save(nextMeeting);
    setMeeting(nextMeeting);
  };

  const saveActionItems = async (todos: { content: string; assignee?: string }[]) => {
    if (!meeting?.id || !todos.length) return;
    const existing = new Set(
      actionItems.map((item) => `${item.content}::${item.assignee || ''}`)
    );
    const createdItems: ActionItem[] = [];

    for (const todo of todos) {
      const content = (todo.content || '').trim();
      if (!content) continue;
      const assignee = todo.assignee || '';
      const key = `${content}::${assignee}`;
      if (existing.has(key)) continue;

      const newItem = {
        meeting_id: meeting.id,
        content,
        assignee,
        due_date: '',
        priority: 'medium',
        status: 'pending',
        created_at: new Date().toISOString(),
      } as const;
      const id = await actionService.create(newItem);
      createdItems.push({ ...newItem, id });
      existing.add(key);
    }

    if (createdItems.length) {
      setActionItems((prev) => [...createdItems, ...prev]);
    }
  };

  const handleTitleSave = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === meeting?.title) {
      setIsEditingTitle(false);
      setTitleDraft(meeting?.title ?? '');
      return;
    }
    try {
      setTitleSaving(true);
      await saveMeetingUpdates({ title: trimmed });
      setIsEditingTitle(false);
    } catch (error: any) {
      alert('保存会议标题失败: ' + error);
    } finally {
      setTitleSaving(false);
    }
  };

  const tagMap = useMemo(() => {
    return new Map(tags.map((tag) => [tag.name, tag]));
  }, [tags]);

  const tagGroups = useMemo(() => {
    const groups = new Map<string, string[]>();
    tags.forEach((tag) => {
      const { group } = splitTagName(tag.name);
      const list = groups.get(group) ?? [];
      list.push(tag.name);
      groups.set(group, list);
    });
    return Array.from(groups.entries());
  }, [tags]);

  const recommendedTags = useMemo(() => {
    if (!meeting) return [] as string[];
    const candidates = recommendTags(tags, meeting.title, displayTranscript);
    return candidates.map((tag) => tag.name);
  }, [meeting, tags, displayTranscript]);

  const handleTagToggle = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagName) ? prev.filter((tag) => tag !== tagName) : [...prev, tagName]
    );
  };

  const handleTagSave = async () => {
    try {
      await saveMeetingUpdates({ tags: selectedTags });
      setTagDialogOpen(false);
    } catch (error: any) {
      alert('保存标签失败: ' + error);
    }
  };

  const handleApplyRecommendations = async () => {
    const next = Array.from(new Set([...selectedTags, ...recommendedTags]));
    setSelectedTags(next);
    try {
      await saveMeetingUpdates({ tags: next });
    } catch (error: any) {
      alert('应用推荐标签失败: ' + error);
    }
  };

  const { meetings } = useMeetingsStore();

  useEffect(() => {
    if (!id) return;
    const meetingId = Number(id);
    const cached = meetings.find((item) => item.id === meetingId) || null;
    if (cached) {
      setMeeting(cached);
      setTitleDraft(cached.title);
      setSelectedTags(cached.tags || []);
      setLoading(false);
      setDetailLoading(true);
    } else {
      setLoading(true);
    }
    meetingService.getById(meetingId)
      .then((data) => {
        setMeeting(data);
        setTitleDraft(data.title);
        setSelectedTags(data.tags || []);
        setLoading(false);
        setDetailLoading(false);
      })
      .catch((error) => {
        console.error(error);
        setLoading(false);
        setDetailLoading(false);
      });
  }, [id, meetings]);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  useEffect(() => {
    if (!parsedSegments.length) {
      setSpeakerProfiles([]);
      return;
    }
    setSpeakerProfiles(buildSpeakerProfiles(parsedSegments));
  }, [parsedSegments]);

  useEffect(() => {
    if (!meeting?.id) return;
    actionService.getAll()
      .then((items) => {
        const scoped = items.filter((item) => item.meeting_id === meeting.id);
        setActionItems(scoped);
      })
      .catch((error) => console.error('Failed to load action items:', error));
  }, [meeting?.id]);

  useEffect(() => {
    if (!showEditModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      handleSaveTranscript();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showEditModal, editedTranscript, meeting]);

  const handleGenerateSummary = async () => {
    if (!meeting) return;

    setGeneratingSummary(true);
    try {
      const settings = await settingsService.get();
      const llmConfig = {
        llmUrl: settings.llm_service_url || 'http://localhost:8080/v1/chat/completions',
        llmModel: settings.llm_model || '',
        llmApiKey: settings.llm_api_key || '',
      };
      const summary = await generateMeetingSummary(meeting.transcript, llmConfig);
      const overviewText = summary.overview || summary.raw || '';
      const shouldUpdateTitle =
        settings.auto_update_title === true || settings.auto_update_title === 'true';
      const nextTitle = shouldUpdateTitle
        ? buildAutoMeetingTitle(summary, meeting.title, 10)
        : meeting.title;
      await saveMeetingUpdates({
        title: nextTitle,
        summary: overviewText,
        keypoints: summary.keyPoints.length ? JSON.stringify(summary.keyPoints) : meeting.keypoints,
      });
      await saveActionItems(summary.todos);
    } catch (err: any) {
      alert('生成摘要失败: ' + err);
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handleGenerateKeypoints = async () => {
    if (!meeting) return;

    setGeneratingKeypoints(true);
    try {
      const settings = await settingsService.get();
      const llmConfig = {
        llmUrl: settings.llm_service_url || 'http://localhost:8080/v1/chat/completions',
        llmModel: settings.llm_model || '',
        llmApiKey: settings.llm_api_key || '',
      };
      const summary = await generateMeetingSummary(meeting.transcript, llmConfig);
      const overviewText = summary.overview || summary.raw || '';
      await saveMeetingUpdates({
        keypoints: summary.keyPoints.length ? JSON.stringify(summary.keyPoints) : meeting.keypoints,
        summary: meeting.summary || overviewText,
      });
    } catch (error: any) {
      alert('生成关键要点失败: ' + error);
    } finally {
      setGeneratingKeypoints(false);
    }
  };

  const handleSpeakerClick = (speakerId: string) => {
    const target = speakerProfiles.find((profile) => profile.id === speakerId);
    if (!target) return;
    setActiveSpeakerId(speakerId);
    setSpeakerNameDraft(target.name);
    setSpeakerDialogOpen(true);
  };

  const handleSpeakerSave = async () => {
    if (!activeSpeakerId) {
      setSpeakerDialogOpen(false);
      return;
    }
    const trimmed = speakerNameDraft.trim();
    if (!trimmed) return;

    const nextProfiles = speakerProfiles.map((profile) =>
      profile.id === activeSpeakerId ? { ...profile, name: trimmed } : profile
    );
    setSpeakerProfiles(nextProfiles);
    const nextTranscript = applySpeakerProfiles(meeting?.transcript, nextProfiles);
    if (nextTranscript !== meeting?.transcript) {
      try {
        setSpeakerSaving(true);
        await saveMeetingUpdates({ transcript: nextTranscript });
      } catch (error: any) {
        alert('保存说话人失败: ' + error);
      } finally {
        setSpeakerSaving(false);
      }
    }
    setSpeakerDialogOpen(false);
    setActiveSpeakerId(null);
  };

  const handleDelete = async () => {
    if (!meeting || !id) return;
    setDeleting(true);
    try {
      await meetingService.delete(Number(id));
      navigate('/meetings');
    } catch (err: any) {
      alert('删除失败: ' + err);
    } finally {
      setDeleting(false);
      setShowDeleteDialog(false);
    }
  };

  const handleSaveTranscript = async () => {
    if (!meeting) return;

    try {
      const nextTranscript = editSegments.length > 0
        ? applyTranscriptEdits(meeting.transcript, editSegments.map((segment) => segment.content))
        : editedTranscript;
      await saveMeetingUpdates({ transcript: nextTranscript });
      setShowEditModal(false);
    } catch (err: any) {
      alert('保存失败: ' + err);
    }
  };

  const formatSegmentTime = (start: number | null, end: number | null) => {
    if (start === null) return '';
    if (end === null) return formatDuration(start);
    return `${formatDuration(start)} - ${formatDuration(end)}`;
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!meeting) {
    return (
      <div className="p-6">
        <EmptyState
          icon={FileText}
          title="会议不存在"
          description="该会议可能已被删除或ID无效"
          action={{
            label: "返回会议列表",
            onClick: () => navigate('/meetings')
          }}
        />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            className="gap-2"
          >
            <ArrowLeft className="h-4 w-4" /> 返回
          </Button>
          {isEditingTitle ? (
            <div className="flex items-center gap-2">
              <Input
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    handleTitleSave();
                  }
                  if (event.key === 'Escape') {
                    setIsEditingTitle(false);
                    setTitleDraft(meeting.title);
                  }
                }}
                className="h-9 w-[260px]"
                autoFocus
              />
              <Button size="sm" onClick={handleTitleSave} disabled={titleSaving}>
                {titleSaving ? '保存中...' : '保存'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setIsEditingTitle(false);
                  setTitleDraft(meeting.title);
                }}
              >
                取消
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">{meeting.title}</h2>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIsEditingTitle(true)}
              >
                编辑标题
              </Button>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={handleShareToDingVerse}
            className="gap-2"
            disabled={sharingToDingVerse}
          >
            <Send className="h-4 w-4" />
            {sharingToDingVerse ? '发送中...' : '分享到 DingVerse'}
          </Button>
          <Button variant="outline" onClick={() => setShowExportDialog(true)} className="gap-2">
            <Download className="h-4 w-4" />
            导出
          </Button>
          <Button variant="destructive" onClick={() => setShowDeleteDialog(true)} className="gap-2">
            <Trash2 className="h-4 w-4" />
            删除
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-lg flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" /> 转录文本
              </CardTitle>
              {detailLoading && (
                <span className="text-xs text-muted-foreground">正在加载完整转录...</span>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (parsedSegments.length) {
                    const profiles = buildSpeakerProfiles(parsedSegments);
                    const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
                    const segments = parsedSegments.map((segment, index) => {
                      const speakerId = getSegmentSpeaker(segment) || 'speaker_0';
                      const profile = profileMap.get(speakerId);
                      return {
                        id: `${speakerId}-${index}`,
                        speakerName: profile?.name || speakerId,
                        speakerColor: profile?.color,
                        start: getSegmentTime(segment, 'start'),
                        end: getSegmentTime(segment, 'end'),
                        content: getSegmentText(segment),
                      };
                    });
                    setEditSegments(segments);
                    setEditedTranscript('');
                  } else {
                    setEditSegments([]);
                    setEditedTranscript(displayTranscript);
                  }
                  setShowEditModal(true);
                }}
                className="gap-2"
              >
                <Edit2 className="h-3.5 w-3.5" />
                编辑
              </Button>
            </CardHeader>
            <CardContent className="flex-1">
              <div className="bg-secondary/30 p-4 rounded-lg h-[600px] overflow-y-auto border">
                <TranscriptDisplay
                  transcript={meeting.transcript}
                  speakerProfiles={speakerProfiles}
                  onSpeakerClick={handleSpeakerClick}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center justify-between">
                说话人统计
                {speakerProfiles.length > 0 && (
                  <span className="text-xs text-muted-foreground">{speakerProfiles.length} 位</span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {speakerProfiles.length === 0 ? (
                <span className="text-sm text-muted-foreground">暂无说话人信息</span>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {speakerProfiles.map((profile) => (
                    <div key={profile.id} className="flex items-center gap-2">
                      <SpeakerBadge name={profile.name} color={profile.color} />
                      <span className="text-xs text-muted-foreground">
                        {profile.segmentCount} 段
                        {profile.totalDuration !== null && ` · ${formatDuration(profile.totalDuration)}`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <BrainCircuit className="h-5 w-5 text-primary" /> AI总结
              </CardTitle>
              {!meeting.summary && (
                <Button
                  size="sm"
                  onClick={handleGenerateSummary}
                  disabled={generatingSummary}
                  className="gap-2"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {generatingSummary ? '生成中...' : '生成总结/要点/待办'}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {generatingSummary && <ProgressBar progress={50} className="mb-4" label="正在分析内容..." />}
              {summaryText ? (
                <div className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground p-3 bg-secondary/20 rounded-lg border">
                  {summaryText}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground border-2 border-dashed rounded-lg">
                  <BrainCircuit className="h-10 w-10 mx-auto mb-2 opacity-20" />
                  <p>暂无总结</p>
                  <p className="text-xs opacity-70">点击上方按钮让AI为您总结会议要点</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ListChecks className="h-4 w-4" /> 关键要点
              </CardTitle>
              {!meeting.keypoints && (
                <Button
                  size="sm"
                  onClick={handleGenerateKeypoints}
                  disabled={generatingKeypoints}
                  className="gap-2"
                >
                  {generatingKeypoints ? '生成中...' : '生成'}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {generatingKeypoints && <ProgressBar progress={60} className="mb-4" label="正在提炼要点..." />}
              {keypointsList.length > 0 ? (
                <ul className="space-y-2 text-sm text-muted-foreground">
                  {keypointsList.map((point: string, index: number) => (
                    <li key={`${point}-${index}`} className="flex gap-2">
                      <span className="text-primary">•</span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              ) : meeting.summary ? (
                <div className="text-sm text-muted-foreground">暂无关键要点</div>
              ) : (
                <div className="text-sm text-muted-foreground">请先生成 AI 总结</div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ListChecks className="h-4 w-4" /> 待办事项
              </CardTitle>
            </CardHeader>
            <CardContent>
              {actionItems.length > 0 ? (
                <div className="space-y-3">
                  {actionItems.map((item) => (
                    <div key={item.id} className="rounded-lg border bg-secondary/10 p-3">
                      <div className="text-sm font-medium text-foreground">{item.content}</div>
                      <div className="mt-1 text-xs text-muted-foreground flex flex-wrap gap-2">
                        {item.assignee && <span>负责人: {item.assignee}</span>}
                        {item.due_date && <span>截止: {item.due_date}</span>}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Badge variant="secondary" className="text-xs">
                          {item.priority}
                        </Badge>
                        <Badge variant="secondary" className="text-xs">
                          {item.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              ) : meeting.summary ? (
                <div className="text-sm text-muted-foreground">暂无待办事项</div>
              ) : (
                <div className="text-sm text-muted-foreground">请先生成 AI 总结</div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Tags className="h-4 w-4" /> 标签
              </CardTitle>
              <Button size="sm" variant="outline" onClick={() => setTagDialogOpen(true)}>
                编辑标签
              </Button>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {meeting.tags && meeting.tags.length > 0 ? (
                  meeting.tags.map((tag: string) => {
                    const match = tagMap.get(tag);
                    const label = splitTagName(tag).label || tag;
                    return match ? (
                      <TagBadge key={tag} label={label} color={match.color} />
                    ) : (
                      <Badge key={tag} variant="secondary">
                        {label}
                      </Badge>
                    );
                  })
                ) : (
                  <span className="text-sm text-muted-foreground">暂无标签</span>
                )}
              </div>
              {recommendedTags.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs text-muted-foreground mb-2">智能推荐</div>
                  <div className="flex flex-wrap gap-2">
                    {recommendedTags.map((tag) => {
                      const match = tagMap.get(tag);
                      const label = splitTagName(tag).label || tag;
                      return match ? (
                        <TagBadge key={`rec-${tag}`} label={label} color={match.color} />
                      ) : (
                        <Badge key={`rec-${tag}`} variant="secondary">
                          {label}
                        </Badge>
                      );
                    })}
                  </div>
                  <Button size="sm" variant="ghost" className="mt-2" onClick={handleApplyRecommendations}>
                    应用推荐标签
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="h-4 w-4" /> 元信息
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex justify-between">
                <span>创建时间</span>
                <span className="font-mono text-xs">{new Date(meeting.created_at).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>最后更新</span>
                <span className="font-mono text-xs">{new Date(meeting.updated_at).toLocaleString()}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>导出会议记录</DialogTitle>
            <DialogDescription>选择导出格式</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3">
            <Button variant="outline" onClick={() => handleExport('markdown')} disabled={exporting}>
              导出 Markdown
            </Button>
            <Button variant="outline" onClick={() => handleExport('word')} disabled={exporting}>
              导出 Word
            </Button>
            <Button variant="outline" onClick={() => handleExport('pdf')} disabled={exporting}>
              {exporting ? '导出中...' : '导出 PDF'}
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowExportDialog(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除会议</DialogTitle>
            <DialogDescription>确定要删除会议“{meeting.title}”？此操作无法撤销。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Modal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        title="编辑转录文本"
        size="xl"
      >
        <div className="space-y-4">
          {editSegments.length > 0 ? (
            <div className="space-y-4 max-h-[420px] overflow-y-auto pr-2">
              {editSegments.map((segment, index) => (
                <div key={segment.id} className="border rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2">
                    <SpeakerBadge name={segment.speakerName} color={segment.speakerColor} />
                    {formatSegmentTime(segment.start, segment.end) && (
                      <span className="text-xs text-muted-foreground font-mono">
                        {formatSegmentTime(segment.start, segment.end)}
                      </span>
                    )}
                  </div>
                  <Textarea
                    value={segment.content}
                    onChange={(event) => {
                      const value = event.target.value;
                      setEditSegments((prev) =>
                        prev.map((item, idx) => (idx === index ? { ...item, content: value } : item))
                      );
                    }}
                    className="min-h-[90px] font-sans leading-relaxed"
                  />
                </div>
              ))}
            </div>
          ) : (
            <Textarea
              value={editedTranscript}
              onChange={(e) => setEditedTranscript(e.target.value)}
              className="min-h-[400px] font-sans leading-relaxed"
            />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowEditModal(false)}>
              取消
            </Button>
            <Button onClick={handleSaveTranscript}>
              保存更改
            </Button>
          </div>
        </div>
      </Modal>

      <Dialog open={speakerDialogOpen} onOpenChange={setSpeakerDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑说话人</DialogTitle>
            <DialogDescription>修改显示名称（将同步保存到转录文本）</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              value={speakerNameDraft}
              onChange={(event) => setSpeakerNameDraft(event.target.value)}
              placeholder="请输入说话人名称"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSpeakerDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleSpeakerSave} disabled={speakerSaving}>
              {speakerSaving ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={tagDialogOpen} onOpenChange={setTagDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑标签</DialogTitle>
            <DialogDescription>选择或移除会议标签</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[360px] overflow-y-auto">
            {tagGroups.length === 0 ? (
              <div className="text-sm text-muted-foreground">暂无可用标签</div>
            ) : (
              tagGroups.map(([group, groupTags]) => (
                <div key={group} className="space-y-2">
                  <div className="text-xs text-muted-foreground">{group}</div>
                  <div className="flex flex-wrap gap-2">
                    {groupTags.map((tagName) => {
                      const tag = tagMap.get(tagName);
                      const label = splitTagName(tagName).label || tagName;
                      const checked = selectedTags.includes(tagName);
                      return (
                        <button
                          key={tagName}
                          type="button"
                          onClick={() => handleTagToggle(tagName)}
                          className={`border rounded-full px-2.5 py-1 text-xs ${checked ? 'border-primary' : 'border-transparent'}`}
                        >
                          {tag ? (
                            <TagBadge label={label} color={tag.color} />
                          ) : (
                            <Badge variant="secondary">{label}</Badge>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTagDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleTagSave}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
