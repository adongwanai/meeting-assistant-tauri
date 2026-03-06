import { useEffect, useState, useTransition, type FormEvent } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { cn } from "../lib/utils";
import {
  Home,
  Mic,
  CalendarDays,
  CheckSquare,
  FileText,
  Clock,
  Tags,
  Settings,
  Search,
  Plus,
} from "lucide-react"; // Import icons
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import Toast from "./Toast";
import { settingsService } from "../services";

const navigation = [
  { name: "首页", href: "/", icon: Home },
  { name: "录音列表", href: "/recordings", icon: Mic },
  { name: "会议列表", href: "/meetings", icon: CalendarDays },
  { name: "行动项", href: "/actions", icon: CheckSquare },
  { name: "会议模板", href: "/templates", icon: FileText },
  { name: "标签管理", href: "/tags", icon: Tags },
  { name: "历史记录", href: "/history", icon: Clock },
  { name: "系统设置", href: "/settings", icon: Settings },
];

interface MainLayoutProps {
  children: React.ReactNode;
}

interface DeepLinkRecordPayload {
  title?: string | null;
  template?: string | null;
  meetingTime?: string | null;
  attendees?: Array<{ name: string; email: string }> | null;
  autoTranscribe?: boolean;
}

const buildDeepLinkRecordingRoute = (payload: DeepLinkRecordPayload) => {
  const params = new URLSearchParams();
  params.set('autoStart', '1');
  params.set('deeplinkTs', Date.now().toString());

  const title = payload.title?.trim();
  const template = payload.template?.trim();

  if (title) {
    params.set('title', title);
  }
  if (template) {
    params.set('template', template);
  }
  const meetingTime = payload.meetingTime?.trim();
  if (meetingTime) {
    params.set('meetingTime', meetingTime);
  }
  if (payload.attendees && payload.attendees.length > 0) {
    params.set('attendees', JSON.stringify(payload.attendees));
  }

  params.set('autoTranscribe', payload.autoTranscribe ? '1' : '0');
  return `/recording?${params.toString()}`;
};

export default function MainLayout({ children }: MainLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [globalQuery, setGlobalQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isNavigating, startTransition] = useTransition();
  const [automationSettings, setAutomationSettings] = useState({
    auto_start_recording: false,
    meeting_detection_enabled: false,
    meeting_apps: '',
    calendar_ics_path: '',
    calendar_source: 'ics',
    calendar_dbus_service: '',
    calendar_dbus_path: '',
    calendar_dbus_interface: '',
    calendar_dbus_method: 'GetSchedules',
  });

  useEffect(() => {
    if (location.pathname === '/search') {
      const params = new URLSearchParams(location.search);
      setGlobalQuery(params.get('q') ?? '');
    }
  }, [location]);

  const handleGlobalSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = globalQuery.trim();
    if (!trimmed) return;
    navigate(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  useEffect(() => {
    const parseBool = (value: any, fallback: boolean) => {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') return value === 'true';
      return fallback;
    };

    const initMeetingDetection = async () => {
      try {
        const settings = await settingsService.get();
        const meeting_detection_enabled = parseBool(settings.meeting_detection_enabled, false);
        const auto_start_recording = parseBool(settings.auto_start_recording, false);
        const meeting_apps = settings.meeting_apps || 'zoom,teams,tencent,meeting,feishu,dingtalk,weixin,wechat,voov';
        const calendar_ics_path = settings.calendar_ics_path || '';
        const calendar_source = settings.calendar_source || 'ics';
        const calendar_dbus_service = settings.calendar_dbus_service || '';
        const calendar_dbus_path = settings.calendar_dbus_path || '';
        const calendar_dbus_interface = settings.calendar_dbus_interface || '';
        const calendar_dbus_method = settings.calendar_dbus_method || 'GetSchedules';

        setAutomationSettings({
          auto_start_recording,
          meeting_detection_enabled,
          meeting_apps,
          calendar_ics_path,
          calendar_source,
          calendar_dbus_service,
          calendar_dbus_path,
          calendar_dbus_interface,
          calendar_dbus_method,
        });

        await invoke('start_meeting_detection', {
          config: {
            enabled: meeting_detection_enabled,
            meeting_apps: meeting_apps.split(',').map((item: string) => item.trim()).filter(Boolean),
            calendar_ics_path: calendar_ics_path || null,
            calendar_source,
            calendar_dbus_service: calendar_dbus_service || null,
            calendar_dbus_path: calendar_dbus_path || null,
            calendar_dbus_interface: calendar_dbus_interface || null,
            calendar_dbus_method: calendar_dbus_method || null,
            poll_interval_seconds: 10,
          },
        });
      } catch (error) {
        console.error('Failed to start meeting detection:', error);
      }
    };

    initMeetingDetection();
  }, []);

  useEffect(() => {
    let unlistenDetected: UnlistenFn | null = null;
    let unlistenEnded: UnlistenFn | null = null;
    let unlistenSettings: UnlistenFn | null = null;
    let unlistenDeepLink: UnlistenFn | null = null;

    invoke<DeepLinkRecordPayload | null>('consume_pending_deep_link_record')
      .then((payload) => {
        if (!payload) return;
        setToastMessage('已接收外部录音请求');
        navigate(buildDeepLinkRecordingRoute(payload));
      })
      .catch((error) => {
        console.error('Failed to consume pending deep link:', error);
      });

    listen<{ title: string; source: string }>('meeting-detected', (event) => {
      const title = event.payload?.title || '会议';
      setToastMessage(`检测到会议：${title}`);
      if (automationSettings.auto_start_recording) {
        navigate(`/recording?autoStart=1&title=${encodeURIComponent(title)}`);
      }
    }).then((unlisten) => {
      unlistenDetected = unlisten;
    }).catch((error) => {
      console.error('Failed to listen meeting-detected:', error);
    });

    listen('meeting-ended', () => {
      setToastMessage('会议已结束');
    }).then((unlisten) => {
      unlistenEnded = unlisten;
    }).catch((error) => {
      console.error('Failed to listen meeting-ended:', error);
    });

    listen<any>('settings-updated', (event) => {
      const payload = event.payload || {};
      setAutomationSettings((prev) => ({
        ...prev,
        auto_start_recording: payload.auto_start_recording === 'true',
        meeting_detection_enabled: payload.meeting_detection_enabled === 'true',
        meeting_apps: payload.meeting_apps || prev.meeting_apps,
        calendar_ics_path: payload.calendar_ics_path || prev.calendar_ics_path,
        calendar_source: payload.calendar_source || prev.calendar_source,
        calendar_dbus_service: payload.calendar_dbus_service || prev.calendar_dbus_service,
        calendar_dbus_path: payload.calendar_dbus_path || prev.calendar_dbus_path,
        calendar_dbus_interface: payload.calendar_dbus_interface || prev.calendar_dbus_interface,
        calendar_dbus_method: payload.calendar_dbus_method || prev.calendar_dbus_method,
      }));
    }).then((unlisten) => {
      unlistenSettings = unlisten;
    }).catch((error) => {
      console.error('Failed to listen settings-updated:', error);
    });

    listen<DeepLinkRecordPayload>('deep-link-record', (event) => {
      setToastMessage('已接收外部录音请求');
      navigate(buildDeepLinkRecordingRoute(event.payload || {}));
    }).then((unlisten) => {
      unlistenDeepLink = unlisten;
    }).catch((error) => {
      console.error('Failed to listen deep-link-record:', error);
    });

    return () => {
      if (unlistenDetected) unlistenDetected();
      if (unlistenEnded) unlistenEnded();
      if (unlistenSettings) unlistenSettings();
      if (unlistenDeepLink) unlistenDeepLink();
    };
  }, [automationSettings.auto_start_recording, navigate]);

  return (
    <div className="flex h-screen bg-background text-foreground font-sans antialiased">
      {/* Sidebar */}
      <nav className="w-64 border-r bg-card flex-shrink-0 flex flex-col">
        <div className="p-6">
          <h1 className="text-xl font-bold flex items-center gap-2 text-primary">
            <div className="bg-primary text-primary-foreground p-1.5 rounded-lg">
              <Mic className="h-5 w-5" />
            </div>
            <span>会议助手</span>
          </h1>
        </div>
        <ul className="flex-1 px-3 space-y-1 mt-2">
          {navigation.map((item) => {
            const isActive = location.pathname === item.href;
            return (
              <li key={item.name}>
                <Link
                  to={item.href}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-all duration-200",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-md"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {item.name}
                </Link>
              </li>
            );
          })}
        </ul>

        {/* User Profile or bottom actions could go here */}
        <div className="p-4 border-t">
          <div className="flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground">
            <div className="h-8 w-8 rounded-full bg-secondary flex items-center justify-center">
              <span className="font-semibold text-xs">US</span>
            </div>
            <div>
              <p className="font-medium text-foreground">User Name</p>
              <p className="text-xs">Premium Plan</p>
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden bg-background/50">
        {/* Header */}
        <header className="h-16 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 px-6 flex items-center justify-between sticky top-0 z-10">
          <div className="flex-1 max-w-xl">
            <form className="relative" onSubmit={handleGlobalSearch}>
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="搜索会议、录音内容..."
                className="pl-9 w-full bg-secondary/50 border-transparent focus-visible:bg-background focus-visible:border-ring transition-all"
                value={globalQuery}
                onChange={(event) => setGlobalQuery(event.target.value)}
              />
            </form>
          </div>
          <div className="flex items-center gap-4">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="gap-2 shadow-lg hover:shadow-xl transition-all"
              onClick={() => startTransition(() => navigate('/recording'))}
              disabled={isNavigating}
            >
              <Plus className="h-4 w-4" />
              {isNavigating ? '加载中...' : '新建会议'}
            </Button>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
      {toastMessage && (
        <Toast
          message={toastMessage}
          type="info"
          onClose={() => setToastMessage(null)}
        />
      )}
    </div>
  );
}
