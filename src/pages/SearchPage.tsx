import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMeetingsStore, useRecordingsStore, useTagsStore } from '../store';
import { EmptyState, Tag as TagBadge } from '../components';
import { parseTranscript, buildSpeakerProfiles } from '../lib/transcript';
import { splitTagName } from '../lib/tagging';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { FileText, Mic, Search, Tags } from 'lucide-react';

// Safe date parsing
const safeDate = (dateStr: string | Date) => {
  try {
    const date = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
    return isNaN(date.getTime()) ? new Date() : date;
  } catch {
    return new Date();
  }
};

export default function SearchPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { meetings, loading: meetingsLoading, fetchMeetings } = useMeetingsStore();
  const { recordings, loading: recordingsLoading, fetchRecordings } = useRecordingsStore();
  const { tags, fetchTags } = useTagsStore();

  const initialQuery = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('q') ?? '';
  }, [location.search]);

  const [query, setQuery] = useState(initialQuery);
  const [speakerFilter, setSpeakerFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    fetchMeetings();
    fetchRecordings();
    fetchTags();
  }, [fetchMeetings, fetchRecordings, fetchTags]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const stored = window.localStorage.getItem('search_history');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setHistory(parsed.filter((item) => typeof item === 'string'));
        }
      } catch (error) {
        return;
      }
    }
  }, []);

  const trimmedQuery = query.trim();
  useEffect(() => {
    if (trimmedQuery === initialQuery.trim()) return;

    const params = new URLSearchParams();
    if (trimmedQuery) {
      params.set('q', trimmedQuery);
    }

    const search = params.toString();
    navigate(`/search${search ? `?${search}` : ''}`, { replace: true });
  }, [trimmedQuery, initialQuery, navigate]);

  const normalizedQuery = trimmedQuery.toLowerCase();
  const normalizedSpeaker = speakerFilter.trim().toLowerCase();

  useEffect(() => {
    if (!trimmedQuery) return;
    setHistory((prev) => {
      const next = [trimmedQuery, ...prev.filter((item) => item !== trimmedQuery)].slice(0, 8);
      window.localStorage.setItem('search_history', JSON.stringify(next));
      return next;
    });
  }, [trimmedQuery]);

  const highlightText = (text: string) => {
    if (!text || !normalizedQuery) return text;
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    if (!terms.length) return text;
    const regex = new RegExp(`(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return text.split(regex).map((part, index) => {
      const lower = part.toLowerCase();
      return terms.includes(lower)
        ? <mark key={index} className="bg-yellow-200 text-foreground">{part}</mark>
        : part;
    });
  };
  const hasFilters = Boolean(startDate || endDate || speakerFilter.trim() || selectedTags.length > 0);

  const meetingResults = useMemo(() => {
    if (!normalizedQuery && !hasFilters) return [];
    return meetings.filter((meeting) => {
      const transcriptText = parseTranscript(meeting.transcript || '').text.toLowerCase();
      const titleMatch = normalizedQuery ? meeting.title?.toLowerCase().includes(normalizedQuery) ?? false : true;
      const transcriptMatch = normalizedQuery ? transcriptText.includes(normalizedQuery) : true;
      const summaryMatch = normalizedQuery
        ? meeting.summary?.toLowerCase().includes(normalizedQuery) ?? false
        : true;
      const tagMatch = selectedTags.length === 0
        || (meeting.tags && selectedTags.every((tag) => meeting.tags.includes(tag)));

      const dateMatch = (() => {
        if (!startDate && !endDate) return true;
        const createdAt = safeDate(meeting.created_at).getTime();
        const start = startDate ? safeDate(startDate).getTime() : -Infinity;
        const end = endDate ? safeDate(endDate).getTime() + 86400000 : Infinity;
        return createdAt >= start && createdAt <= end;
      })();

      const speakerMatch = (() => {
        if (!normalizedSpeaker) return true;
        const profiles = buildSpeakerProfiles(parseTranscript(meeting.transcript || '').segments);
        return profiles.some((profile) =>
          profile.name?.toLowerCase().includes(normalizedSpeaker) ?? false
        );
      })();

      const matchesQuery = titleMatch || transcriptMatch || summaryMatch;
      return matchesQuery && tagMatch && dateMatch && speakerMatch;
    });
  }, [meetings, normalizedQuery, selectedTags, startDate, endDate, normalizedSpeaker, hasFilters]);

  const recordingResults = useMemo(() => {
    if (!normalizedQuery && !hasFilters) return [];
    return recordings.filter((recording) => {
      const titleMatch = normalizedQuery ? recording.title.toLowerCase().includes(normalizedQuery) : true;
      const transcriptMatch = normalizedQuery
        ? recording.transcript
          ? parseTranscript(recording.transcript).text.toLowerCase().includes(normalizedQuery)
          : false
        : true;
      const dateMatch = (() => {
        if (!startDate && !endDate) return true;
        const createdAt = safeDate(recording.created_at).getTime();
        const start = startDate ? safeDate(startDate).getTime() : -Infinity;
        const end = endDate ? safeDate(endDate).getTime() + 86400000 : Infinity;
        return createdAt >= start && createdAt <= end;
      })();
      return (titleMatch || transcriptMatch) && dateMatch;
    });
  }, [recordings, normalizedQuery, startDate, endDate, hasFilters]);

  const loading = meetingsLoading || recordingsLoading;
  const hasResults = meetingResults.length > 0 || recordingResults.length > 0;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 text-foreground">
          <Search className="h-5 w-5 text-primary" />
          <h2 className="text-2xl font-bold tracking-tight">搜索</h2>
        </div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索会议、录音内容..."
          className="max-w-xl"
        />
        {history.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {history.map((item) => (
              <Button
                key={item}
                size="sm"
                variant="ghost"
                onClick={() => setQuery(item)}
                className="h-7 px-2"
              >
                {item}
              </Button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 max-w-5xl">
          <div>
            <label className="text-xs text-muted-foreground">开始日期</label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">结束日期</label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">说话人</label>
            <Input
              value={speakerFilter}
              onChange={(e) => setSpeakerFilter(e.target.value)}
              placeholder="说话人名称"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground flex items-center gap-1">
              <Tags className="h-3 w-3" /> 标签
            </label>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const label = splitTagName(tag.name).label || tag.name;
                const checked = selectedTags.includes(tag.name);
                return (
                  <button
                    key={tag.name}
                    type="button"
                    onClick={() =>
                      setSelectedTags((prev) =>
                        checked ? prev.filter((item) => item !== tag.name) : [...prev, tag.name]
                      )
                    }
                    className={`border rounded-full px-2.5 py-1 text-xs ${checked ? 'border-primary' : 'border-transparent'}`}
                  >
                    <TagBadge label={label} color={tag.color} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : !trimmedQuery && !hasFilters ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={Search}
              title="请输入关键词"
              description="支持搜索会议标题、转录文本、摘要或使用筛选条件"
            />
          </CardContent>
        </Card>
      ) : !hasResults ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={Search}
              title="暂无搜索结果"
              description="请尝试更换关键词"
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {meetingResults.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-muted-foreground">会议</h3>
              <div className="space-y-3">
                {meetingResults.map((meeting) => (
                  <Card key={`meeting-${meeting.id}`} className="hover:shadow-md transition-shadow">
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-primary" />
                            <h4 className="font-semibold line-clamp-1">{highlightText(meeting.title)}</h4>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {safeDate(meeting.created_at).toLocaleString()}
                          </p>
                        </div>
                        <Badge variant="secondary">会议</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {highlightText(meeting.summary || parseTranscript(meeting.transcript || '').text || '暂无内容预览')}
                      </p>
                      {meeting.tags && meeting.tags.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {meeting.tags.map((tag) => {
                            const label = splitTagName(tag).label || tag;
                            const match = tags.find((item) => item.name === tag);
                            return match ? (
                              <TagBadge key={tag} label={label} color={match.color} />
                            ) : (
                              <Badge key={tag} variant="secondary">{label}</Badge>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex justify-end">
                        <Button size="sm" variant="outline" onClick={() => navigate(`/detail/${meeting.id}`)}>
                          查看会议
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {recordingResults.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-muted-foreground">录音</h3>
              <div className="space-y-3">
                {recordingResults.map((recording) => (
                  <Card key={`recording-${recording.id}`} className="hover:shadow-md transition-shadow">
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Mic className="h-4 w-4 text-primary" />
                            <h4 className="font-semibold line-clamp-1">{highlightText(recording.title)}</h4>
                          </div>
                      <p className="text-xs text-muted-foreground">
                        {safeDate(recording.created_at).toLocaleString()}
                      </p>
                        </div>
                        <Badge variant={recording.transcription_status === 'completed' ? 'default' : 'secondary'}>
                          {recording.transcription_status === 'completed' ? '已转录' : '待转录'}
                        </Badge>
                      </div>
                      {recording.transcript && (
                        <p className="text-sm text-muted-foreground line-clamp-2">
                          {highlightText(parseTranscript(recording.transcript).text || '暂无内容预览')}
                        </p>
                      )}
                      <div className="flex justify-end">
                        <Button size="sm" variant="outline" onClick={() => navigate(`/transcribe/${recording.id}`)}>
                          查看录音
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
