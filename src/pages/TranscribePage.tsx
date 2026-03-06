import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { recordingService, settingsService, meetingService } from '../services';
import { useRecordingsStore } from '../store';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { ProgressBar, TranscriptDisplay, SpeakerBadge } from '../components';
import { ArrowLeft, Mic, FileText, CheckCircle2, AlertCircle, Copy, Play, Download } from 'lucide-react';
import { applySpeakerProfiles, buildSpeakerProfiles, parseTranscript, type SpeakerProfile } from '../lib/transcript';
import { buildAutoMeetingTitle, generateMeetingSummary } from '../lib/llmSummary';
import { useParsedTranscript } from '../hooks/useParsedTranscript';

const TEMPLATE_TAGS: Record<string, string[]> = {
  weekly: ['周例会'],
  review: ['项目评审'],
  alignment: ['需求对齐'],
  client: ['客户沟通'],
  retrospective: ['复盘会议'],
  blank: [],
};

const parseQueryBool = (value: string | null): boolean | null => {
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes'].includes(normalized)) return true;
  if (['0', 'false', 'no'].includes(normalized)) return false;
  return null;
};

const parseAttendeesParam = (value: string | null) => {
  if (!value) return [] as Array<{ name: string; email: string }>;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [] as Array<{ name: string; email: string }>;
    return parsed
      .map((item: any) => ({
        name: typeof item?.name === 'string' ? item.name.trim() : '',
        email: typeof item?.email === 'string' ? item.email.trim() : '',
      }))
      .filter((item: { name: string; email: string }) => item.name || item.email);
  } catch (error) {
    return [] as Array<{ name: string; email: string }>;
  }
};

export default function TranscribePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { recordings } = useRecordingsStore();
  const [recording, setRecording] = useState<any>(null);
  const [recordingLoading, setRecordingLoading] = useState(true);
  const [recordingError, setRecordingError] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState('');
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingIntervalRef = useRef<number | null>(null);
  const autoTranscribeRef = useRef(false);
  const [speakerProfiles, setSpeakerProfiles] = useState<SpeakerProfile[]>([]);
  const [speakerDialogOpen, setSpeakerDialogOpen] = useState(false);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [speakerNameDraft, setSpeakerNameDraft] = useState('');
  const [speakerSaving, setSpeakerSaving] = useState(false);

  const sanitizeFileName = (value: string) => value.replace(/[\\/:*?"<>|]/g, '_');
  const escapeHtml = (value: string) => value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const downloadFile = (content: string, fileName: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const transcriptValue = transcript ?? '';
  const autoOverride = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return parseQueryBool(params.get('auto'));
  }, [location.search]);

  const createMeetingOverride = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return parseQueryBool(params.get('createMeeting'));
  }, [location.search]);

  const templateTags = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const template = params.get('template')?.trim().toLowerCase() || '';
    return TEMPLATE_TAGS[template] || [];
  }, [location.search]);

  const meetingTime = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('meetingTime')?.trim() || '';
  }, [location.search]);

  const attendees = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return parseAttendeesParam(params.get('attendees'));
  }, [location.search]);
  const { segments: parsedSegments } = useParsedTranscript(transcriptValue);

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.max(0, Math.floor(seconds));
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const base = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    return hrs > 0 ? `${hrs.toString().padStart(2, '0')}:${base}` : base;
  };

  const buildMarkdown = () => `# ${recording?.title || '录音转录'}

## 转录文本
${transcriptValue}

创建时间: ${recording ? new Date(recording.created_at).toLocaleString() : ''}
`;

  const buildHtml = () => `<!doctype html>
<html lang="zh">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(recording?.title || '录音转录')}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 24px; line-height: 1.6; }
      h1, h2 { margin-bottom: 12px; }
      pre { white-space: pre-wrap; background: #f8f8f8; padding: 12px; border-radius: 8px; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(recording?.title || '录音转录')}</h1>
    <h2>转录文本</h2>
    <pre>${escapeHtml(transcriptValue)}</pre>
    <p>创建时间: ${recording ? escapeHtml(new Date(recording.created_at).toLocaleString()) : ''}</p>
  </body>
</html>`;

  const handleExport = (format: 'markdown' | 'word' | 'pdf') => {
    if (!recording) return;
    const safeTitle = sanitizeFileName(recording.title || '录音转录');

    if (format === 'markdown') {
      downloadFile(buildMarkdown(), `${safeTitle}.md`, 'text/markdown');
      setShowExportDialog(false);
      return;
    }

    const htmlContent = buildHtml();
    if (format === 'word') {
      downloadFile(htmlContent, `${safeTitle}.doc`, 'application/msword');
      setShowExportDialog(false);
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('无法打开导出窗口，请检查弹窗拦截设置。');
      return;
    }
    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
    setShowExportDialog(false);
  };

  useEffect(() => {
    if (id) {
      const recordId = Number(id);
      const cached = recordings.find((item) => item.id === recordId) || null;
      if (cached) {
        setRecording(cached);
        setRecordingLoading(true);
      } else {
        setRecording(null);
        setRecordingLoading(true);
      }
      setRecordingError('');
      recordingService.getById(recordId)
        .then((data) => {
          setRecording(data);
          setRecordingLoading(false);
        })
        .catch((error) => {
          console.error(error);
          setRecordingError(String(error));
          setRecordingLoading(false);
        });
    }
  }, [id, recordings]);

  useEffect(() => {
    autoTranscribeRef.current = false;
    setTranscript(null);
  }, [id]);

  useEffect(() => {
    if (recording?.transcript && transcript === null) {
      setTranscript(recording.transcript);
    }
  }, [recording, transcript]);

  useEffect(() => {
    if (!parsedSegments.length) {
      setSpeakerProfiles([]);
      return;
    }
    setSpeakerProfiles(buildSpeakerProfiles(parsedSegments));
  }, [parsedSegments]);

  useEffect(() => {
    if (!recording || transcribing || transcript !== null || autoTranscribeRef.current) return;

    const autoRun = async () => {
      try {
        const settings = await settingsService.get();
        const shouldAutoTranscribe = autoOverride !== null
          ? autoOverride
          : settings.auto_transcribe === true || settings.auto_transcribe === 'true';
        if (shouldAutoTranscribe) {
          autoTranscribeRef.current = true;
          handleTranscribe();
        }
      } catch (error) {
        console.error('Failed to load auto transcribe setting:', error);
      }
    };

    autoRun();
  }, [recording, transcribing, transcript, autoOverride]);

  useEffect(() => {
    return () => {
      if (streamingIntervalRef.current) {
        window.clearInterval(streamingIntervalRef.current);
        streamingIntervalRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      event.preventDefault();
      if (!transcriptValue && !transcribing) {
        handleTranscribe();
        return;
      }
      if (transcriptValue && !isStreaming) {
        handleCreateMeeting();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [transcriptValue, transcribing, isStreaming, recording]);

  const streamTranscript = (fullText: string, finalValue?: string) => {
    if (streamingIntervalRef.current) {
      window.clearInterval(streamingIntervalRef.current);
      streamingIntervalRef.current = null;
    }

    const chunkSize = 24;
    let index = 0;
    setTranscript('');
    setIsStreaming(true);

    streamingIntervalRef.current = window.setInterval(() => {
      index = Math.min(fullText.length, index + chunkSize);
      setTranscript(fullText.slice(0, index));

      if (index >= fullText.length) {
        if (streamingIntervalRef.current) {
          window.clearInterval(streamingIntervalRef.current);
          streamingIntervalRef.current = null;
        }
        setIsStreaming(false);
        if (finalValue !== undefined) {
          setTranscript(finalValue);
        }
      }
    }, 40);
  };

  const refreshRecording = async (applyTranscript: boolean) => {
    if (!id) return null;
    const updated = await recordingService.getById(Number(id));
    setRecording(updated);
    if (applyTranscript && updated?.transcript) {
      setTranscript(updated.transcript);
    }
    return updated;
  };

  const handleTranscribe = async () => {
    if (!recording) return;

    setTranscribing(true);
    setProgress(0);
    setError('');

    let progressInterval: number | null = null;

    try {
      const settings = await settingsService.get();
      const asrUrl = settings.asr_service_url || 'http://localhost:8000/asr';
      const chunkingEnabled = settings.transcription_chunking_enabled === true
        || settings.transcription_chunking_enabled === 'true';
      const rawChunkSeconds = Number(settings.transcription_chunk_seconds || 0) || 0;
      const chunkSeconds = chunkingEnabled && rawChunkSeconds > 0 ? rawChunkSeconds : undefined;

      // Simulate progress
      progressInterval = window.setInterval(() => {
        setProgress((p) => Math.min(90, p + 10));
      }, 500);

      const result = await recordingService.transcribe(Number(id), asrUrl, chunkSeconds);

      if (progressInterval) {
        window.clearInterval(progressInterval);
      }
      setProgress(100);
      setTranscribing(false);

      const updated = await refreshRecording(false);
      const transcriptText = result || updated?.transcript || '';
      const displayText = parseTranscript(transcriptText).text || transcriptText;
      const isStructured = transcriptText.trim().startsWith('{') || transcriptText.trim().startsWith('[');
      if (displayText) {
        if (isStructured) {
          streamTranscript(displayText, transcriptText);
        } else {
          streamTranscript(displayText);
        }
      }

      const parseBool = (value: any) => value === true || value === 'true';
      const autoSummary = parseBool(settings.auto_generate_summary);
      const autoUpdateTitle = parseBool(settings.auto_update_title);
      const shouldCreateMeeting = createMeetingOverride !== null
        ? createMeetingOverride
        : parseBool(settings.auto_create_meeting);

      if (!transcriptText) {
        await refreshRecording(true);
        return;
      }

      if (autoSummary && shouldCreateMeeting) {
        setSummarizing(true);
        try {
          const llmConfig = {
            llmUrl: settings.llm_service_url || 'http://localhost:8080/v1/chat/completions',
            llmModel: settings.llm_model || '',
            llmApiKey: settings.llm_api_key || '',
          };
          const summary = await generateMeetingSummary(transcriptText, llmConfig);
          const overviewText = summary.overview || summary.raw || '';
          const title = autoUpdateTitle
            ? buildAutoMeetingTitle(summary, recording?.title || '新会议', 10)
            : recording?.title || '新会议';
          const meeting = {
            title,
            meeting_time: meetingTime || undefined,
            attendees,
            transcript: transcriptText,
            summary: overviewText,
            keypoints: summary.keyPoints.length ? JSON.stringify(summary.keyPoints) : '',
            tags: templateTags,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          const meetingId = await meetingService.save(meeting);
          navigate('/detail/' + meetingId);
          return;
        } catch (summaryError) {
          console.error('Auto summary failed:', summaryError);
        } finally {
          setSummarizing(false);
        }
      }

      if (shouldCreateMeeting && !autoSummary) {
        const meeting = {
          title: recording?.title || '新会议',
          meeting_time: meetingTime || undefined,
          attendees,
          transcript: transcriptText,
          tags: templateTags,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const meetingId = await meetingService.save(meeting);
        navigate('/detail/' + meetingId);
        return;
      }

      await refreshRecording(true);
    } catch (err: any) {
      setError(err.toString());
      setTranscribing(false);
      try {
        await refreshRecording(true);
      } catch (refreshError) {
        console.error('Failed to refresh recording:', refreshError);
      }
    } finally {
      if (progressInterval) {
        window.clearInterval(progressInterval);
      }
    }
  };

  const handleCreateMeeting = async () => {
    if (!transcriptValue || isStreaming) return;

    try {
      const meeting = {
        title: recording?.title || '新会议',
        meeting_time: meetingTime || undefined,
        attendees,
        transcript: transcriptValue,
        tags: templateTags,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const meetingId = await meetingService.save(meeting);
      navigate('/detail/' + meetingId);
    } catch (err: any) {
      alert('创建会议失败: ' + err);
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

    const nextTranscript = applySpeakerProfiles(transcriptValue, nextProfiles);
    if (nextTranscript !== transcriptValue && recording?.id) {
      try {
        setSpeakerSaving(true);
        await recordingService.updateTranscription(recording.id, nextTranscript);
        setTranscript(nextTranscript);
        setRecording({
          ...recording,
          transcript: nextTranscript,
          transcription_status: 'completed',
        });
      } catch (saveError) {
        alert('保存说话人信息失败: ' + saveError);
      } finally {
        setSpeakerSaving(false);
      }
    }

    setSpeakerDialogOpen(false);
    setActiveSpeakerId(null);
  };

  const handleGenerateSummary = async () => {
    if (!transcriptValue || isStreaming) return;

    setSummarizing(true);
    try {
      const settings = await settingsService.get();
      const parseBool = (value: any) => value === true || value === 'true';
      const autoUpdateTitle = parseBool(settings.auto_update_title);
      const llmConfig = {
        llmUrl: settings.llm_service_url || 'http://localhost:8080/v1/chat/completions',
        llmModel: settings.llm_model || '',
        llmApiKey: settings.llm_api_key || '',
      };
      const summary = await generateMeetingSummary(transcriptValue, llmConfig);
      const overviewText = summary.overview || summary.raw || '';
      const title = autoUpdateTitle
        ? buildAutoMeetingTitle(summary, recording?.title || '新会议', 10)
        : recording?.title || '新会议';
      // Create meeting with summary
      const meeting = {
        title,
        meeting_time: meetingTime || undefined,
        attendees,
        transcript: transcriptValue,
        summary: overviewText,
        keypoints: summary.keyPoints.length ? JSON.stringify(summary.keyPoints) : '',
        tags: templateTags,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const meetingId = await meetingService.save(meeting);
      navigate('/detail/' + meetingId);
    } catch (err: any) {
      alert('生成摘要失败: ' + err);
      setSummarizing(false);
    }
  };

  if (!recording) {
    return (
      <div className="flex justify-center items-center h-screen">
        {recordingLoading ? (
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        ) : (
          <div className="text-sm text-muted-foreground">加载失败：{recordingError || '录音不存在'}</div>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/recordings')}
          className="gap-2"
        >
          <ArrowLeft className="h-4 w-4" /> 返回
        </Button>
        <h2 className="text-2xl font-bold tracking-tight">音频转录</h2>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mic className="h-5 w-5 text-primary" /> 音频信息
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">标题</p>
              <p className="font-medium">{recording.title}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">时长</p>
              <p className="font-medium font-mono">
                {Math.floor(recording.duration / 60)}:{(recording.duration % 60).toString().padStart(2, '0')}
              </p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">状态</p>
              <Badge variant={recording.transcription_status === 'completed' ? 'default' : 'secondary'}>
                {recording.transcription_status === 'completed'
                  ? '已转录'
                  : recording.transcription_status === 'partial'
                    ? '转录中'
                    : '待转录'}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      {recording.transcription_status === 'partial' && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center space-y-3 py-6">
            <p className="text-sm text-muted-foreground">检测到未完成的转录进度</p>
            <Button onClick={handleTranscribe} className="gap-2">
              <Play className="h-4 w-4" /> 继续转录
            </Button>
          </CardContent>
        </Card>
      )}

      {!transcriptValue && !transcribing && (
        <Card className="border-dashed py-8">
          <CardContent className="flex flex-col items-center justify-center space-y-4">
            <div className="p-4 bg-primary/10 rounded-full">
              <FileText className="h-8 w-8 text-primary" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-lg font-semibold">准备就绪</h3>
              <p className="text-muted-foreground">点击下方按钮开始将音频转换为文本</p>
            </div>
            <Button size="lg" onClick={handleTranscribe} className="gap-2">
              <Play className="h-4 w-4" /> 开始ASR转录
            </Button>
          </CardContent>
        </Card>
      )}

      {transcribing && (
        <Card>
          <CardContent className="pt-6">
            <ProgressBar progress={progress} label="正在转录中，请稍候..." />
            <p className="text-xs text-muted-foreground mt-2 text-center">正在调用本地ASR模型进行语音识别</p>
          </CardContent>
        </Card>
      )}

      {error && (
        <div className="bg-destructive/10 border-destructive/20 text-destructive px-4 py-3 rounded-lg flex items-center gap-2">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
      )}

      {recordingLoading && (
        <div className="text-sm text-muted-foreground">正在加载完整转录...</div>
      )}

      {transcriptValue && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              说话人信息
              {speakerProfiles.length > 0 && (
                <span className="text-xs text-muted-foreground">共 {speakerProfiles.length} 位</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {speakerProfiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">当前转录暂无说话人标注</p>
            ) : (
              <div className="flex flex-wrap gap-4">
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
      )}

      {transcriptValue && (
        <Card className="border-primary/20 shadow-md">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3 border-b bg-secondary/10">
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-600" /> 转录完成
              {isStreaming && <span className="text-xs text-muted-foreground">流式输出中...</span>}
            </CardTitle>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(transcriptValue)} className="gap-2" disabled={isStreaming}>
                <Copy className="h-3.5 w-3.5" /> 复制
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowExportDialog(true)} className="gap-2" disabled={isStreaming}>
                <Download className="h-3.5 w-3.5" /> 导出
              </Button>
              <Button size="sm" onClick={handleCreateMeeting} disabled={isStreaming}>
                保存会议
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={handleGenerateSummary}
                disabled={summarizing || isStreaming}
              >
                {summarizing ? '生成中...' : '生成AI总结'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="p-6 max-h-[500px] overflow-y-auto bg-background">
              <TranscriptDisplay
                transcript={transcriptValue}
                speakerProfiles={speakerProfiles}
                onSpeakerClick={handleSpeakerClick}
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>导出转录文本</DialogTitle>
            <DialogDescription>选择导出格式</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3">
            <Button variant="outline" onClick={() => handleExport('markdown')}>
              导出 Markdown
            </Button>
            <Button variant="outline" onClick={() => handleExport('word')}>
              导出 Word
            </Button>
            <Button variant="outline" onClick={() => handleExport('pdf')}>
              导出 PDF
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowExportDialog(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
    </div>
  );
}
