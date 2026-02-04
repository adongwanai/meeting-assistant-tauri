import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMeetingsStore, useRecordingsStore } from '../store';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { History, Clock, FileText, Mic } from 'lucide-react';
import { EmptyState } from '../components';

type HistoryItem = {
  id: number;
  title: string;
  createdAt: string;
  type: 'meeting' | 'recording';
  status?: string;
  duration?: number;
  preview?: string;
};

export default function HistoryPage() {
  const navigate = useNavigate();
  const { meetings, loading: meetingsLoading, fetchMeetings } = useMeetingsStore();
  const { recordings, loading: recordingsLoading, fetchRecordings } = useRecordingsStore();

  useEffect(() => {
    fetchMeetings();
    fetchRecordings();
  }, [fetchMeetings, fetchRecordings]);

  const historyItems = useMemo(() => {
    const meetingItems: HistoryItem[] = meetings.map((meeting) => ({
      id: meeting.id ?? 0,
      title: meeting.title,
      createdAt: meeting.created_at,
      type: 'meeting',
      preview: meeting.transcript?.slice(0, 120),
    }));

    const recordingItems: HistoryItem[] = recordings.map((recording) => ({
      id: recording.id ?? 0,
      title: recording.title,
      createdAt: recording.created_at,
      type: 'recording',
      status: recording.transcription_status,
      duration: recording.duration,
    }));

    return [...meetingItems, ...recordingItems]
      .filter((item) => item.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [meetings, recordings]);

  const loading = meetingsLoading || recordingsLoading;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center gap-3">
        <div className="bg-primary/10 p-2 rounded-lg text-primary">
          <History className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">历史记录</h2>
          <p className="text-sm text-muted-foreground">按时间顺序查看会议与录音</p>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : historyItems.length === 0 ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={Clock}
              title="还没有历史记录"
              description="您的操作历史将会显示在这里"
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {historyItems.map((item, index) => (
            <div key={`${item.type}-${item.id}`} className="relative pl-10">
              <div className="absolute left-3 top-2 h-3 w-3 rounded-full bg-primary"></div>
              {index !== historyItems.length - 1 && (
                <div className="absolute left-[18px] top-6 bottom-0 w-px bg-border"></div>
              )}
              <Card className="shadow-sm">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {item.type === 'meeting' ? (
                          <FileText className="h-4 w-4 text-primary" />
                        ) : (
                          <Mic className="h-4 w-4 text-primary" />
                        )}
                        <h3 className="text-base font-semibold line-clamp-1">{item.title}</h3>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">
                        {item.type === 'meeting' ? '会议' : '录音'}
                      </Badge>
                      {item.type === 'recording' && (
                        <Badge variant={item.status === 'completed' ? 'default' : 'secondary'}>
                          {item.status === 'completed' ? '已转录' : '待转录'}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {item.type === 'recording' ? (
                    <div className="text-sm text-muted-foreground">
                      时长：{item.duration ? `${Math.floor(item.duration / 60)}:${Math.floor(item.duration % 60).toString().padStart(2, '0')}` : '0:00'}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      {item.preview || '暂无内容预览'}
                    </p>
                  )}
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(item.type === 'meeting' ? `/detail/${item.id}` : `/transcribe/${item.id}`)}
                    >
                      查看详情
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
