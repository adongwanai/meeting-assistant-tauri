import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { settingsService } from '../services';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent } from '../components/ui/card';
import { ArrowLeft, Mic, Pause, Square, Play } from 'lucide-react';
import { WaveformVisualizer } from '../components';

const TEMPLATE_TITLES: Record<string, string> = {
  weekly: '周例会',
  review: '项目评审',
  alignment: '需求对齐',
  client: '客户沟通',
  retrospective: '复盘会议',
  blank: '新会议',
};

const parseAutoTranscribeParam = (value: string | null): boolean | null => {
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes'].includes(normalized)) return true;
  if (['0', 'false', 'no'].includes(normalized)) return false;
  return null;
};

const parseAttendeesParam = (value: string | null) => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item: any) => ({
        name: typeof item?.name === 'string' ? item.name.trim() : '',
        email: typeof item?.email === 'string' ? item.email.trim() : '',
      }))
      .filter((item: { name: string; email: string }) => item.name || item.email);
  } catch (error) {
    return [];
  }
};

export default function RecordingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [title, setTitle] = useState('新会议');
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const sessionIdRef = useRef('');
  const audioLevelUnlistenRef = useRef<UnlistenFn | null>(null);
  const templateRef = useRef<string | null>(null);
  const autoTranscribeRef = useRef<boolean | null>(null);
  const meetingTimeRef = useRef<string | null>(null);
  const attendeesRef = useRef<Array<{ name: string; email: string }>>([]);

  useEffect(() => {
    return () => {
      if (isRecording && sessionIdRef.current) {
        invoke('stop_recording', { sessionId: sessionIdRef.current }).catch(console.error);
      }
      if (audioLevelUnlistenRef.current) {
        audioLevelUnlistenRef.current();
        audioLevelUnlistenRef.current = null;
      }
    };
  }, [isRecording]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const autoStart = params.get('autoStart') === '1';
    const titleParam = params.get('title')?.trim();
    const templateParam = params.get('template')?.trim().toLowerCase() || null;
    const validTemplate = templateParam && Object.prototype.hasOwnProperty.call(TEMPLATE_TITLES, templateParam)
      ? templateParam
      : null;
    const meetingTime = params.get('meetingTime')?.trim() || '';
    const attendees = parseAttendeesParam(params.get('attendees'));
    const autoTranscribe = parseAutoTranscribeParam(params.get('autoTranscribe'));

    templateRef.current = validTemplate;
    autoTranscribeRef.current = autoTranscribe;
    meetingTimeRef.current = meetingTime || null;
    attendeesRef.current = attendees;

    if (titleParam) {
      setTitle(titleParam);
    } else if (validTemplate) {
      setTitle(TEMPLATE_TITLES[validTemplate]);
    }

    if (autoStart) {
      if (isRecording) {
        alert('已有录音进行中');
        return;
      }
      handleStartRecording();
    }
  }, [location.search]);

  useEffect(() => {
    let interval: number;
    if (isRecording && !isPaused) {
      interval = window.setInterval(() => {
        setDuration((d) => d + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isRecording, isPaused]);

  useEffect(() => {
    let unlisten: UnlistenFn | null = null;
    listen('meeting-ended', () => {
      if (isRecording) {
        handleStopRecording();
      }
    }).then((stop) => {
      unlisten = stop;
    }).catch((error) => {
      console.error('Failed to listen meeting-ended:', error);
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [isRecording]);

  useEffect(() => {
    if (!isRecording) {
      if (audioLevelUnlistenRef.current) {
        audioLevelUnlistenRef.current();
        audioLevelUnlistenRef.current = null;
      }
      return;
    }

    let active = true;
    listen<number>('audio-level', (event) => {
      if (!active) return;
      if (isPaused) {
        setAudioLevel(0);
        return;
      }
      setAudioLevel(event.payload);
    }).then((unlisten) => {
      if (!active) {
        unlisten();
        return;
      }
      audioLevelUnlistenRef.current = unlisten;
    }).catch((error) => {
      console.error('Failed to listen audio-level:', error);
    });

    return () => {
      active = false;
      if (audioLevelUnlistenRef.current) {
        audioLevelUnlistenRef.current();
        audioLevelUnlistenRef.current = null;
      }
    };
  }, [isRecording, isPaused]);

  const formatTime = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    const h = hours.toString().padStart(2, '0');
    const m = minutes.toString().padStart(2, '0');
    const s = secs.toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  const handleStartRecording = async () => {
    if (isRecording) return;

    const newSessionId = Date.now().toString();
    sessionIdRef.current = newSessionId;
    setIsRecording(true);
    setIsPaused(false);
    setDuration(0);
    try {
      await invoke('start_recording', { sessionId: newSessionId });
    } catch (error) {
      setIsRecording(false);
      setIsPaused(false);
      sessionIdRef.current = '';
      alert('启动录音失败: ' + error);
    }
  };

  const handlePauseRecording = async () => {
    if (!sessionIdRef.current) return;

    try {
      if (isPaused) {
        await invoke('resume_recording', { sessionId: sessionIdRef.current });
        setIsPaused(false);
      } else {
        await invoke('pause_recording', { sessionId: sessionIdRef.current });
        setIsPaused(true);
      }
    } catch (error) {
      alert('暂停/继续录音失败: ' + error);
    }
  };

  const handleStopRecording = async () => {
    if (!sessionIdRef.current) return;

    try {
      const audioPath = await invoke<string>('stop_recording', {
        sessionId: sessionIdRef.current
      });
      setIsRecording(false);
      setIsPaused(false);
      sessionIdRef.current = '';

      const recording = {
        title,
        audio_path: audioPath,
        duration,
        transcription_status: 'pending' as const,
        created_at: new Date().toISOString(),
      };

      const recordingId = await invoke<number>('save_recording', { recording });
      let autoCreateMeeting = false;
      try {
        const settings = await settingsService.get();
        autoCreateMeeting = settings.auto_create_meeting === true || settings.auto_create_meeting === 'true';
      } catch (error) {
        console.error('Failed to load auto-create setting:', error);
      }

      const query = new URLSearchParams();
      if (templateRef.current) {
        query.set('template', templateRef.current);
      }
      const autoTranscribe = autoTranscribeRef.current !== null
        ? autoTranscribeRef.current
        : (autoCreateMeeting ? true : null);
      if (autoTranscribe !== null) {
        query.set('auto', autoTranscribe ? '1' : '0');
      }
      if (autoCreateMeeting && autoTranscribe !== false) {
        query.set('createMeeting', '1');
      }
      if (meetingTimeRef.current) {
        query.set('meetingTime', meetingTimeRef.current);
      }
      if (attendeesRef.current.length > 0) {
        query.set('attendees', JSON.stringify(attendeesRef.current));
      }
      const queryString = query.toString();
      navigate(queryString ? `/transcribe/${recordingId}?${queryString}` : `/transcribe/${recordingId}`);
    } catch (error) {
      alert('停止录音失败: ' + error);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative">
      <Button
        variant="ghost"
        className="absolute top-6 left-6 gap-2 text-muted-foreground hover:text-foreground"
        onClick={() => navigate(-1)}
      >
        <ArrowLeft className="h-4 w-4" /> 返回
      </Button>

      <div className="w-full max-w-2xl space-y-12">
        <div className="text-center space-y-2">
          <Input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="text-3xl font-bold text-center border-none shadow-none bg-transparent focus-visible:ring-0 placeholder:text-muted-foreground/50 h-auto p-0"
            placeholder="输入会议标题..."
          />
          <p className="text-sm text-muted-foreground">
            {isRecording ? (isPaused ? '已暂停' : '正在录音...') : '准备就绪'}
          </p>
        </div>

        <div className="text-center py-8 relative">
          <div className={`text-6xl font-mono tabular-nums tracking-widest font-bold transition-colors duration-300 ${isRecording && !isPaused ? 'text-primary' : 'text-muted-foreground'}`}>
            {formatTime(duration)}
          </div>
          {isRecording && !isPaused && (
            <div className="absolute top-0 right-0 left-0 bottom-0 flex items-center justify-center pointer-events-none opacity-10">
              <div className="w-64 h-64 bg-primary rounded-full animate-ping"></div>
            </div>
          )}
        </div>

        <Card className="border-none shadow-none bg-transparent">
          <CardContent className="p-0">
            <WaveformVisualizer
              isRecording={isRecording && !isPaused}
              audioLevel={audioLevel}
              className="w-full h-32"
            />
          </CardContent>
        </Card>

        <div className="flex justify-center gap-8 items-center">
          {!isRecording ? (
            <Button
              size="icon"
              className="rounded-full w-20 h-20 shadow-xl bg-destructive hover:bg-destructive/90 transition-all hover:scale-105"
              onClick={handleStartRecording}
            >
              <Mic className="h-8 w-8 text-white" />
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="icon"
                className="rounded-full w-16 h-16 border-2"
                onClick={handlePauseRecording}
              >
                {isPaused ? <Play className="h-6 w-6 ml-1" /> : <Pause className="h-6 w-6" />}
              </Button>

              <Button
                variant="destructive"
                size="icon"
                className="rounded-full w-16 h-16 shadow-lg hover:shadow-xl transition-all hover:scale-105"
                onClick={handleStopRecording}
              >
                <Square className="h-6 w-6 fill-current" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
