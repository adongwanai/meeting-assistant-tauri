import { useEffect, useState, useMemo } from 'react';
import { useMeetingsStore, useRecordingsStore } from '../store';
import { parseTranscript, getSegmentTime } from '../lib/transcript';
import { StatCard } from '../components/dashboard/StatCard';
import { QuickActions } from '../components/dashboard/QuickActions';
import { TrendChart } from '../components/dashboard/TrendChart';
import { DistributionChart } from '../components/dashboard/DistributionChart';
import { Mic, Clock, Calendar, TrendingUp } from 'lucide-react';
import { format, subDays, isSameDay, parseISO } from 'date-fns';
import { zhCN } from 'date-fns/locale';

export default function HomePage() {
  const { meetings, fetchMeetings } = useMeetingsStore();
  const { recordings, fetchRecordings } = useRecordingsStore();
  const [greeting, setGreeting] = useState('');

  useEffect(() => {
    fetchMeetings();
    fetchRecordings();

    const hour = new Date().getHours();
    if (hour < 12) setGreeting('早上好');
    else if (hour < 18) setGreeting('下午好');
    else setGreeting('晚上好');
  }, [fetchMeetings, fetchRecordings]);

  const stats = useMemo(() => {
    let totalSeconds = 0;
    let meetingsLast7Days = 0;
    const last7Days = Array.from({ length: 7 }, (_, i) => {
      const d = subDays(new Date(), 6 - i);
      return {
        date: format(d, 'MM-dd'),
        fullDate: d,
        count: 0
      };
    });

    const durationBuckets = [
      { name: '短会 (<15m)', value: 0, color: '#4ade80' },
      { name: '常规 (15-45m)', value: 0, color: '#3b82f6' },
      { name: '长会 (>45m)', value: 0, color: '#f59e0b' },
    ];

    meetings.forEach(meeting => {
      // Trend calc
      const meetingDate = parseISO(meeting.created_at);
      const dayStat = last7Days.find(d => isSameDay(d.fullDate, meetingDate));
      if (dayStat) {
        dayStat.count++;
        meetingsLast7Days++;
      }
    });

    const recordingDurations = recordings
      .map(recording => recording.duration)
      .filter((duration) => Number.isFinite(duration) && duration > 0);

    const durationSource = recordingDurations.length > 0
      ? recordingDurations
      : meetings
        .map((meeting) => {
          if (!meeting.transcript) return 0;
          const parsed = parseTranscript(meeting.transcript);
          if (!parsed.segments.length) return 0;
          const segmentTimes = parsed.segments
            .map(segment => getSegmentTime(segment, 'end') ?? getSegmentTime(segment, 'start'))
            .filter((value): value is number => value !== null && Number.isFinite(value));
          return segmentTimes.length > 0 ? Math.max(...segmentTimes) : 0;
        })
        .filter((duration) => duration > 0);

    durationSource.forEach((duration) => {
      totalSeconds += duration;
      const minutes = duration / 60;
      if (minutes < 15) durationBuckets[0].value++;
      else if (minutes <= 45) durationBuckets[1].value++;
      else durationBuckets[2].value++;
    });

    return {
      totalMeetings: meetings.length,
      totalHours: (totalSeconds / 3600).toFixed(1),
      trendData: last7Days,
      distributionData: durationBuckets.filter(b => b.value > 0),
      weeklyCount: meetingsLast7Days
    };
  }, [meetings, recordings]);

  return (
    <div className="space-y-6 p-8 max-w-[1600px] mx-auto animate-in fade-in duration-500">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            {greeting}，朋友
          </h1>
          <p className="text-muted-foreground mt-1">
            又是效率满满的一天，准备好开始新的会议了吗？
          </p>
        </div>
        <div className="text-right hidden md:block">
          <p className="text-sm font-medium text-foreground">
            {format(new Date(), 'yyyy年MM月dd日 EEEE', { locale: zhCN })}
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <QuickActions />

      {/* Core Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          icon={Calendar}
          label="总会议数"
          value={stats.totalMeetings}
          subtext="累计记录所有会议"
        />
        <StatCard
          icon={Clock}
          label="总时长 (小时)"
          value={stats.totalHours}
          subtext="高效沟通时间"
        />
        <StatCard
          icon={TrendingUp}
          label="本周会议"
          value={stats.weeklyCount}
          trend={{ value: 12, label: '较上周', positive: true }} // Mock trend for now
        />
        <StatCard
          icon={Mic}
          label="最近更新"
          value={meetings.length > 0 ? format(parseISO(meetings[0].created_at), 'MM-dd') : '--'}
          subtext={meetings.length > 0 ? meetings[0].title : '无记录'}
        />
      </div>

      {/* Analytics Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-[350px]">
        <TrendChart
          data={stats.trendData}
          className="lg:col-span-2"
        />
        <DistributionChart
          data={stats.distributionData}
        />
      </div>

    </div>
  );
}
