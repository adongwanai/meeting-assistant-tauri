import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMeetingsStore, useTagsStore } from '../store';
import { EmptyState, SearchBox, Toast, Tag as TagBadge } from '../components';
import type { Meeting, Recording } from '../types';
import { buildSpeakerProfiles, parseTranscript, getSegmentSpeaker, getSegmentTime } from '../lib/transcript';
import { normalizeSummary, parseSummaryResponse } from '../lib/llmSummary';
import { splitTagName } from '../lib/tagging';
import { SpeakerBadge } from '../components';
import { meetingService, recordingService } from '../services';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Trash2, Calendar, FileText, Pencil, Check, X, Clock, Users, Plus } from 'lucide-react';

export default function MeetingsPage() {
  const navigate = useNavigate();
  const { meetings, loading, fetchMeetings, deleteMeeting } = useMeetingsStore();
  const { tags, fetchTags } = useTagsStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [meetingToDelete, setMeetingToDelete] = useState<Meeting | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [recordingOptions, setRecordingOptions] = useState<Recording[]>([]);
  const [recordingLoading, setRecordingLoading] = useState(false);
  const [creatingFromRecordingId, setCreatingFromRecordingId] = useState<number | null>(null);
  const [toastMessage, setToastMessage] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    fetchMeetings();
    fetchTags();
  }, [fetchMeetings, fetchTags]);

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.trim()) {
      useMeetingsStore.getState().searchMeetings(query);
    } else {
      fetchMeetings();
    }
  };

  const handleDelete = async () => {
    if (!meetingToDelete?.id) {
      alert('无效的会议ID');
      setMeetingToDelete(null);
      return;
    }

    setDeletingId(meetingToDelete.id);
    try {
      await deleteMeeting(meetingToDelete.id);
      setToastMessage({ message: '会议已删除', type: 'success' });
    } catch (error) {
      const errorMsg = '删除失败：' + (error instanceof Error ? error.message : String(error));
      setToastMessage({ message: errorMsg, type: 'error' });
    } finally {
      setDeletingId(null);
      setMeetingToDelete(null);
    }
  };

  const filteredMeetings = searchQuery
    ? meetings
    : meetings;

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.max(0, Math.floor(seconds));
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const base = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    return hrs > 0 ? `${hrs.toString().padStart(2, '0')}:${base}` : base;
  };

  const openCreateDialog = async () => {
    setCreateDialogOpen(true);
    setRecordingLoading(true);
    try {
      const recordings = await recordingService.getAll();
      const available = recordings.filter((recording) =>
        recording.transcription_status === 'completed' && recording.transcript
      );
      setRecordingOptions(available);
    } catch (error) {
      setToastMessage({ message: `获取录音列表失败: ${error}`, type: 'error' });
    } finally {
      setRecordingLoading(false);
    }
  };

  const handleCreateFromRecording = async (recording: Recording) => {
    if (!recording.transcript) {
      setToastMessage({ message: '该录音没有转录文本', type: 'error' });
      return;
    }

    setCreatingFromRecordingId(recording.id ?? null);
    try {
      const meeting = {
        title: recording.title || '新会议',
        transcript: recording.transcript,
        tags: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const meetingId = await meetingService.save(meeting);
      setCreateDialogOpen(false);
      setToastMessage({ message: '会议创建成功', type: 'success' });
      navigate(`/detail/${meetingId}`);
    } catch (error) {
      setToastMessage({ message: `创建会议失败: ${error}`, type: 'error' });
    } finally {
      setCreatingFromRecordingId(null);
    }
  };

  const getMeetingMeta = (meeting: Meeting) => {
    const summaryText = meeting.summary?.trim() || '';
    const parsedSummary = summaryText ? parseSummaryResponse(summaryText) : null;
    const normalizedSummary = parsedSummary ? normalizeSummary(parsedSummary, summaryText) : null;
    const previewSource = normalizedSummary?.overview || normalizedSummary?.raw || summaryText;
    const preview = previewSource
      ? previewSource.slice(0, 150)
      : '等待触发会议总结';

    if (!meeting.transcript) {
      return {
        preview,
        speakerProfiles: [] as ReturnType<typeof buildSpeakerProfiles>,
        duration: null,
        speakerCount: null,
      };
    }

    const parsed = parseTranscript(meeting.transcript);
    const speakerProfiles = parsed.segments.length ? buildSpeakerProfiles(parsed.segments) : [];

    let maxEnd = 0;
    const speakers = new Set<string>();
    parsed.segments.forEach((segment) => {
      const speaker = getSegmentSpeaker(segment);
      if (speaker) {
        speakers.add(speaker);
      }
      const end = getSegmentTime(segment, 'end');
      if (end !== null) {
        maxEnd = Math.max(maxEnd, end);
      }
    });

    return {
      preview,
      speakerProfiles,
      duration: maxEnd > 0 ? formatDuration(maxEnd) : null,
      speakerCount: speakers.size > 0 ? speakers.size : null,
    };
  };

  const tagMap = useMemo(() => {
    return new Map(tags.map((tag) => [tag.name, tag]));
  }, [tags]);

  const startEditing = (meeting: any) => {
    setEditingId(meeting.id);
    setEditTitle(meeting.title);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditTitle('');
  };

  const saveTitle = async (meeting: any) => {
    if (editTitle.trim()) {
      await useMeetingsStore.getState().saveMeeting({ ...meeting, title: editTitle });
      setEditingId(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">所有会议</h2>
          <p className="text-muted-foreground mt-1">查看和管理您的会议记录与摘要</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => navigate('/recording')} className="gap-2">
            <Plus className="h-4 w-4" /> 新建会议
          </Button>
          <Button variant="outline" size="sm" onClick={openCreateDialog} className="gap-2">
            <Plus className="h-4 w-4" /> 从录音创建
          </Button>
          <div className="text-sm font-medium bg-secondary px-3 py-1 rounded-full text-secondary-foreground">
            共 {meetings.length} 个会议
          </div>
        </div>
      </div>

      <div className="max-w-md">
        <SearchBox
          placeholder="搜索会议标题、内容..."
          onSearch={handleSearch}
          value={searchQuery}
          onChange={setSearchQuery}
        />
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : meetings.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6">
            <EmptyState
              icon={FileText}
              title="还没有会议记录"
              description="点击“新建会议”开始记录您的第一个会议"
              action={{
                label: "新建会议",
                onClick: () => navigate('/recording'),
              }}
            />
          </CardContent>
        </Card>
      ) : filteredMeetings.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6">
            <EmptyState
              icon={FileText}
              title="暂无匹配的会议"
              description="尝试调整搜索关键词"
              action={{
                label: "清空搜索",
                onClick: () => handleSearch(''),
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredMeetings.map((meeting) => {
            const { preview, duration, speakerCount, speakerProfiles } = getMeetingMeta(meeting);
            return (
            <Card
              key={meeting.id}
              className="group hover:shadow-lg transition-all duration-300 border-muted-foreground/20 cursor-pointer flex flex-col"
              onClick={() => navigate(`/detail/${meeting.id}`)}
            >
              <CardHeader className="pb-3">
                <div className="flex justify-between items-start gap-2">
                  {editingId === meeting.id ? (
                    <div className="flex items-center gap-2 w-full">
                      <Input
                        value={editTitle}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditTitle(e.target.value)}
                        onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        className="h-8"
                        autoFocus
                      />
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-green-600" onClick={(e: React.MouseEvent) => { e.stopPropagation(); saveTitle(meeting); }}>
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={(e: React.MouseEvent) => { e.stopPropagation(); cancelEditing(); }}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between w-full gap-2 group/title">
                      <CardTitle className="text-lg font-bold line-clamp-2 leading-tight group-hover:text-primary transition-colors">
                        {meeting.title}
                      </CardTitle>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 opacity-0 group-hover/title:opacity-100 transition-opacity flex-shrink-0"
                        onClick={(e: React.MouseEvent) => { e.stopPropagation(); startEditing(meeting); }}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>
                <div className="flex items-center text-xs text-muted-foreground mt-2 gap-2">
                  <Calendar className="h-3.5 w-3.5" />
                  {new Date(meeting.created_at).toLocaleDateString()}
                </div>
                {(duration || speakerCount) && (
                  <div className="flex flex-wrap items-center text-xs text-muted-foreground mt-2 gap-3">
                    {duration && (
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {duration}
                      </span>
                    )}
                    {speakerCount && (
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" /> {speakerCount} 人
                      </span>
                    )}
                  </div>
                )}
              </CardHeader>
              <CardContent className="flex-1 pb-4">
                <p className="text-muted-foreground text-sm line-clamp-3 leading-relaxed">
                  {preview}
                </p>
                {speakerProfiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {speakerProfiles.slice(0, 3).map((profile) => (
                      <SpeakerBadge key={profile.id} name={profile.name} color={profile.color} />
                    ))}
                    {speakerProfiles.length > 3 && (
                      <span className="text-xs text-muted-foreground">
                        +{speakerProfiles.length - 3}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-4">
                  {(Array.isArray(meeting.tags) ? meeting.tags : []).map((tag) => {
                    const match = tagMap.get(tag);
                    const label = splitTagName(tag).label || tag;
                    return match ? (
                      <TagBadge key={tag} label={label} color={match.color} />
                    ) : (
                      <Badge key={tag} variant="secondary" className="font-normal">
                        {label}
                      </Badge>
                    );
                  })}
                </div>
              </CardContent>
              <CardFooter className="pt-0 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e: React.MouseEvent) => {
                    e.stopPropagation();
                    setMeetingToDelete(meeting);
                  }}
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 h-8 px-2"
                >
                  <Trash2 className="h-4 w-4 mr-1" /> 删除
                </Button>
              </CardFooter>
            </Card>
          );
        })}
        </div>
      )}
      <Dialog
        open={meetingToDelete !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setMeetingToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除会议</DialogTitle>
            <DialogDescription>
              确定要删除会议“{meetingToDelete?.title}”吗？此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setMeetingToDelete(null)}
              disabled={deletingId !== null}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deletingId !== null}
            >
              {deletingId !== null ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>从录音创建会议</DialogTitle>
            <DialogDescription>选择一条已完成转录的录音</DialogDescription>
          </DialogHeader>
          {recordingLoading ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              正在加载录音列表...
            </div>
          ) : recordingOptions.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              暂无可用录音，请先完成转录
            </div>
          ) : (
            <div className="space-y-3 max-h-[300px] overflow-y-auto">
              {recordingOptions.map((recording) => (
                <button
                  key={recording.id}
                  type="button"
                  className="w-full border rounded-lg px-4 py-3 text-left hover:border-primary/60 hover:bg-secondary/40 transition-colors"
                  onClick={() => handleCreateFromRecording(recording)}
                  disabled={creatingFromRecordingId === recording.id}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-foreground line-clamp-1">{recording.title}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        时长 {formatDuration(recording.duration)} · {new Date(recording.created_at).toLocaleDateString()}
                      </div>
                    </div>
                    <Badge variant="secondary" className="text-xs">
                      {creatingFromRecordingId === recording.id ? '创建中...' : '创建'}
                    </Badge>
                  </div>
                </button>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {toastMessage && (
        <Toast
          message={toastMessage.message}
          type={toastMessage.type}
          onClose={() => setToastMessage(null)}
        />
      )}
    </div>
  );
}
