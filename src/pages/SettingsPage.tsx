import { useEffect, useState } from 'react';
import { llmService, settingsService } from '../services';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardHeader, CardTitle, CardContent, CardDescription, CardFooter } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Settings, Server, Activity, Save, RefreshCw, Info } from 'lucide-react';

const isLocalLlmUrl = (url: string) => {
  const trimmed = (url || '').trim();
  if (!trimmed) return true;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch (error) {
    return trimmed.includes('localhost') || trimmed.includes('127.0.0.1');
  }
};

const isIpHost = (host: string) => {
  if (!host) return false;
  const normalized = host.toLowerCase();
  const ipv4Pattern = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  return ipv4Pattern.test(normalized) || normalized.includes(':');
};

const requiresCloudModelAndApiKey = (url: string) => {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (!host || isLocalLlmUrl(url) || isIpHost(host) || host.endsWith('.local')) {
      return false;
    }
    return /[a-z]/.test(host);
  } catch (error) {
    return false;
  }
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<any>({
    asr_service_url: 'http://localhost:8000/asr',
    llm_service_url: 'http://localhost:8080/v1/chat/completions',
    llm_model: '',
    llm_api_key: '',
    meeting_detection_enabled: false,
    calendar_ics_path: '',
    calendar_source: 'ics',
    calendar_dbus_service: '',
    calendar_dbus_path: '',
    calendar_dbus_interface: '',
    calendar_dbus_method: 'GetSchedules',
    meeting_apps: 'zoom,teams,tencent,meeting,feishu,dingtalk,weixin,wechat,voov',
    auto_start_recording: false,
    auto_transcribe: false,
    auto_generate_summary: false,
    auto_update_title: true,
    auto_create_meeting: false,
    transcription_chunking_enabled: false,
    transcription_chunk_seconds: 0,
  });
  const [discovering, setDiscovering] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestStatus, setLlmTestStatus] = useState<{ type: 'idle' | 'running' | 'success' | 'error'; text: string }>({
    type: 'idle',
    text: '',
  });
  const [discoveredServices, setDiscoveredServices] = useState<any[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const s = await settingsService.get();
      const parseBool = (value: any, fallback: boolean) => {
        if (typeof value === 'boolean') return value;
        if (typeof value === 'string') return value === 'true';
        return fallback;
      };
      const chunkSeconds = Number(s.transcription_chunk_seconds || 0) || 0;
      const chunkingEnabled = parseBool(s.transcription_chunking_enabled, chunkSeconds > 0);
      setSettings({
        asr_service_url: s.asr_service_url || 'http://localhost:8000/asr',
        llm_service_url: s.llm_service_url || 'http://localhost:8080/v1/chat/completions',
        llm_model: s.llm_model || '',
        llm_api_key: s.llm_api_key || '',
        meeting_detection_enabled: parseBool(s.meeting_detection_enabled, false),
        calendar_ics_path: s.calendar_ics_path || '',
        calendar_source: 'ics',
        calendar_dbus_service: '',
        calendar_dbus_path: '',
        calendar_dbus_interface: '',
        calendar_dbus_method: 'GetSchedules',
        meeting_apps: s.meeting_apps || 'zoom,teams,tencent,meeting,feishu,dingtalk,weixin,wechat,voov',
        auto_start_recording: parseBool(s.auto_start_recording, false),
        auto_transcribe: parseBool(s.auto_transcribe, false),
        auto_generate_summary: parseBool(s.auto_generate_summary, false),
        auto_update_title: parseBool(s.auto_update_title, true),
        auto_create_meeting: parseBool(s.auto_create_meeting, false),
        transcription_chunking_enabled: chunkingEnabled,
        transcription_chunk_seconds: chunkSeconds,
      });
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const llmServiceUrl = (settings.llm_service_url || '').trim();
      const llmModel = (settings.llm_model || '').trim();
      const llmApiKey = (settings.llm_api_key || '').trim();
      const needsCloudCredentials = requiresCloudModelAndApiKey(llmServiceUrl);

      if (needsCloudCredentials && (!llmModel || !llmApiKey)) {
        setMessage({ type: 'error', text: '云端 LLM 服务需要同时配置模型名称和 API Key' });
        setSaving(false);
        return;
      }

      const payload = {
        asr_service_url: settings.asr_service_url,
        llm_service_url: llmServiceUrl,
        llm_model: llmModel,
        llm_api_key: llmApiKey,
        meeting_detection_enabled: String(settings.meeting_detection_enabled),
        calendar_ics_path: settings.calendar_ics_path,
        calendar_source: 'ics',
        calendar_dbus_service: '',
        calendar_dbus_path: '',
        calendar_dbus_interface: '',
        calendar_dbus_method: 'GetSchedules',
        meeting_apps: settings.meeting_apps,
        auto_start_recording: String(settings.auto_start_recording),
        auto_transcribe: String(settings.auto_transcribe),
        auto_generate_summary: String(settings.auto_generate_summary),
        auto_update_title: String(settings.auto_update_title),
        auto_create_meeting: String(settings.auto_create_meeting),
        transcription_chunking_enabled: String(settings.transcription_chunking_enabled),
        transcription_chunk_seconds: String(settings.transcription_chunk_seconds),
      };

      await settingsService.update(payload);
      await invoke('start_meeting_detection', {
        config: {
          enabled: settings.meeting_detection_enabled,
          calendar_ics_path: settings.calendar_ics_path || null,
          calendar_source: 'ics',
          calendar_dbus_service: null,
          calendar_dbus_path: null,
          calendar_dbus_interface: null,
          calendar_dbus_method: null,
          meeting_apps: settings.meeting_apps.split(',').map((item: string) => item.trim()).filter(Boolean),
          poll_interval_seconds: 10,
        },
      });
      emit('settings-updated', payload).catch((error) => {
        console.error('Failed to emit settings-updated:', error);
      });
      setMessage({ type: 'success', text: '设置已保存' });
      setTimeout(() => setMessage(null), 3000);
    } catch (err: any) {
      setMessage({ type: 'error', text: '保存失败: ' + err });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscoverServices = async () => {
    setDiscovering(true);
    setMessage(null);
    try {
      const services = await settingsService.discoverServices();
      setDiscoveredServices(services);

      if (services.length === 0) {
        setMessage({ type: 'error', text: '未发现任何服务' });
      } else {
        setMessage({ type: 'success', text: `发现 ${services.length} 个服务` });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: '发现服务失败: ' + err });
    } finally {
      setDiscovering(false);
    }
  };

  const handleTestLlmConnection = async () => {
    setTestingLlm(true);
    setMessage(null);
    setLlmTestStatus({ type: 'running', text: '正在测试连接，请稍候...' });
    try {
      const llmServiceUrl = (settings.llm_service_url || '').trim();
      const llmModel = (settings.llm_model || '').trim();
      const llmApiKey = (settings.llm_api_key || '').trim();

      if (!llmServiceUrl) {
        setMessage({ type: 'error', text: '请先填写 LLM 服务地址' });
        setLlmTestStatus({ type: 'error', text: '请先填写 LLM 服务地址' });
        return;
      }

      if (requiresCloudModelAndApiKey(llmServiceUrl) && (!llmModel || !llmApiKey)) {
        setMessage({ type: 'error', text: '云端 LLM 服务测试前需补全模型名称和 API Key' });
        setLlmTestStatus({ type: 'error', text: '云端 LLM 服务测试前需补全模型名称和 API Key' });
        return;
      }

      const result = await llmService.testConnection(
        llmServiceUrl,
        llmModel || undefined,
        llmApiKey || undefined
      );
      const preview = (result.responsePreview || '').replace(/\s+/g, ' ').trim();
      const shortPreview = preview.length > 80 ? `${preview.slice(0, 80)}...` : preview;
      const text = shortPreview
        ? `${result.message}，返回：${shortPreview}`
        : result.message;
      setMessage({ type: 'success', text });
      setLlmTestStatus({ type: 'success', text });
    } catch (error: any) {
      const text = `LLM 连通测试失败: ${error}`;
      setMessage({ type: 'error', text });
      setLlmTestStatus({ type: 'error', text });
    } finally {
      setTestingLlm(false);
    }
  };

  const selectService = (service: any) => {
    if (service.service_type === 'ASR') {
      setSettings({ ...settings, asr_service_url: service.url });
    } else if (service.service_type === 'LLM') {
      setSettings({ ...settings, llm_service_url: service.url });
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center gap-4 border-b pb-6">
        <div className="bg-primary/10 p-2 rounded-lg text-primary">
          <Settings className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-3xl font-bold tracking-tight">系统设置</h2>
          <p className="text-muted-foreground">配置语音识别(ASR)和语言模型(LLM)服务连接</p>
        </div>
      </div>

      {message && (
        <div className={`px-4 py-3 rounded-md border flex items-center gap-2 ${message.type === 'error'
          ? 'bg-destructive/10 border-destructive/20 text-destructive'
          : 'bg-green-50 border-green-200 text-green-600'
          }`}>
          <Activity className="h-4 w-4" />
          {message.text}
        </div>
      )}

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-5 w-5" /> 服务连接配置
            </CardTitle>
            <CardDescription>
              手动输入或自动发现本地网络中的AI服务
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="asr-url">ASR服务地址 (语音转文字)</Label>
              <Input
                id="asr-url"
                type="text"
                value={settings.asr_service_url}
                onChange={(e) => setSettings({ ...settings, asr_service_url: e.target.value })}
                placeholder="http://localhost:8000/asr"
              />
              <p className="text-xs text-muted-foreground">用于将会议录音转换为文本的后端服务地址</p>
              {discoveredServices.filter((service) => service.service_type === 'ASR').length > 0 && (
                <select
                  className="w-full h-9 px-3 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  value=""
                  onChange={(e) => {
                    const url = e.target.value;
                    if (url) {
                      setSettings({ ...settings, asr_service_url: url });
                    }
                  }}
                >
                  <option value="">选择已发现的 ASR 服务</option>
                  {discoveredServices
                    .filter((service) => service.service_type === 'ASR')
                    .map((service: any) => (
                      <option key={service.url} value={service.url}>{service.name} - {service.url}</option>
                    ))}
                </select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="llm-url">LLM服务地址 (AI总结)</Label>
              <Input
                id="llm-url"
                type="text"
                value={settings.llm_service_url}
                onChange={(e) => setSettings({ ...settings, llm_service_url: e.target.value })}
                placeholder="http://localhost:8080/v1/chat/completions"
              />
              <p className="text-xs text-muted-foreground">用于生成会议摘要和提取行动项的OpenAI兼容接口地址</p>
              <p className="text-xs text-muted-foreground">
                本地地址可只填 URL；云端域名地址需额外配置模型名称与 API Key。
              </p>
              {discoveredServices.filter((service) => service.service_type === 'LLM').length > 0 && (
                <select
                  className="w-full h-9 px-3 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  value=""
                  onChange={(e) => {
                    const url = e.target.value;
                    if (url) {
                      setSettings({ ...settings, llm_service_url: url });
                    }
                  }}
                >
                  <option value="">选择已发现的 LLM 服务</option>
                  {discoveredServices
                    .filter((service) => service.service_type === 'LLM')
                    .map((service: any) => (
                      <option key={service.url} value={service.url}>{service.name} - {service.url}</option>
                    ))}
                </select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="llm-model">LLM 模型名称</Label>
              <Input
                id="llm-model"
                type="text"
                value={settings.llm_model}
                onChange={(e) => setSettings({ ...settings, llm_model: e.target.value })}
                placeholder="qwen-plus / gpt-4o-mini / deepseek-chat"
              />
              <p className="text-xs text-muted-foreground">云端 OpenAI 兼容服务通常必填模型名</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="llm-api-key">LLM API Key</Label>
              <Input
                id="llm-api-key"
                type="password"
                value={settings.llm_api_key}
                onChange={(e) => setSettings({ ...settings, llm_api_key: e.target.value })}
                placeholder="sk-xxxx"
              />
              <p className="text-xs text-muted-foreground">保存后将用于请求头 Authorization: Bearer &lt;API Key&gt;</p>
            </div>

            {requiresCloudModelAndApiKey(settings.llm_service_url) &&
              (!(settings.llm_model || '').trim() || !(settings.llm_api_key || '').trim()) && (
                <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  当前 LLM 地址为云端域名，请补全模型名称和 API Key 后再保存。
                </div>
              )}

            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleTestLlmConnection}
                disabled={testingLlm}
                className="gap-2"
              >
                <Activity className={`h-4 w-4 ${testingLlm ? 'animate-spin' : ''}`} />
                {testingLlm ? '测试中...' : '测试 LLM 连接'}
              </Button>
            </div>
            {llmTestStatus.type !== 'idle' && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${llmTestStatus.type === 'error'
                  ? 'border-destructive/30 bg-destructive/10 text-destructive'
                  : llmTestStatus.type === 'success'
                    ? 'border-green-300 bg-green-50 text-green-700'
                    : 'border-blue-300 bg-blue-50 text-blue-700'
                  }`}
              >
                {llmTestStatus.text}
              </div>
            )}

            <div className="pt-4 border-t">
              <div className="flex items-center justify-between mb-4">
                <Label className="text-base font-medium">服务自动发现</Label>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDiscoverServices}
                  disabled={discovering}
                  className="gap-2"
                >
                  <RefreshCw className={`h-4 w-4 ${discovering ? 'animate-spin' : ''}`} />
                  {discovering ? '扫描中...' : '扫描网络'}
                </Button>
              </div>

              {discoveredServices.length > 0 && (
                <div className="space-y-3 bg-secondary/30 p-4 rounded-lg">
                  {discoveredServices.map((service, idx) => (
                    <div key={idx} className="flex items-center justify-between bg-background p-3 rounded border shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className={`w-2.5 h-2.5 rounded-full ${service.status === 'Online' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-gray-400'}`}></div>
                        <div>
                          <p className="font-medium text-sm flex items-center gap-2">
                            {service.name}
                            <Badge variant="outline" className="text-[10px] h-5 px-1.5">{service.service_type}</Badge>
                          </p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">{service.url}</p>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => selectService(service)}>
                        应用
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
          <CardFooter className="bg-secondary/10 border-t pt-6">
            <Button className="w-full sm:w-auto gap-2" onClick={handleSaveSettings} disabled={saving}>
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? '保存中...' : '保存所有设置'}
            </Button>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" /> 会议识别与自动化
            </CardTitle>
            <CardDescription>
              从日历或会议软件自动识别会议并触发动作
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">启用会议识别</Label>
              <input
                type="checkbox"
                checked={settings.meeting_detection_enabled}
                onChange={(e) => setSettings({ ...settings, meeting_detection_enabled: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="calendar-ics">日历文件路径 (.ics)</Label>
              <Input
                id="calendar-ics"
                type="text"
                value={settings.calendar_ics_path}
                onChange={(e) => setSettings({ ...settings, calendar_ics_path: e.target.value })}
                placeholder="/path/to/calendar.ics"
              />
              <p className="text-xs text-muted-foreground">
                仅支持 ICS 文件路径（可选）。填写后将自动从日历识别会议。
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="meeting-apps">会议软件关键词</Label>
              <Input
                id="meeting-apps"
                type="text"
                value={settings.meeting_apps}
                onChange={(e) => setSettings({ ...settings, meeting_apps: e.target.value })}
                placeholder="zoom,teams,tencent,meeting"
              />
              <p className="text-xs text-muted-foreground">用逗号分隔，将匹配进程名称</p>
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">检测到会议自动开始录音</Label>
              <input
                type="checkbox"
                checked={settings.auto_start_recording}
                onChange={(e) => setSettings({ ...settings, auto_start_recording: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">录音结束自动转录</Label>
              <input
                type="checkbox"
                checked={settings.auto_transcribe}
                onChange={(e) => setSettings({ ...settings, auto_transcribe: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">录音完成后自动ASR并创建会议</Label>
              <input
                type="checkbox"
                checked={settings.auto_create_meeting}
                onChange={(e) => setSettings({ ...settings, auto_create_meeting: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">转录后自动生成总结</Label>
              <input
                type="checkbox"
                checked={settings.auto_generate_summary}
                onChange={(e) => setSettings({ ...settings, auto_generate_summary: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">总结后自动更新标题</Label>
              <input
                type="checkbox"
                checked={settings.auto_update_title}
                onChange={(e) => setSettings({ ...settings, auto_update_title: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">启用分段转录</Label>
              <input
                type="checkbox"
                checked={settings.transcription_chunking_enabled}
                onChange={(e) => setSettings({ ...settings, transcription_chunking_enabled: e.target.checked })}
                className="h-4 w-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="chunk-seconds">转录切片时长（秒）</Label>
              <Input
                id="chunk-seconds"
                type="number"
                min={0}
                value={settings.transcription_chunk_seconds}
                disabled={!settings.transcription_chunking_enabled}
                onChange={(e) => setSettings({ ...settings, transcription_chunk_seconds: Number(e.target.value) || 0 })}
              />
              <p className="text-xs text-muted-foreground">
                开启后按时长切片转录，可能影响说话人一致性
              </p>
            </div>
          </CardContent>
        </Card>

        {/* About Section */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Info className="h-5 w-5" /> 关于软件
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">当前版本</span>
              <span className="text-sm text-muted-foreground">v1.0.0</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">版权信息</span>
              <span className="text-sm text-muted-foreground">© 2026 CoreSystems Inc. All rights reserved.</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">技术支持</span>
              <a href="#" className="text-sm text-primary hover:underline">support@coresystems.com</a>
            </div>
            <div className="pt-4 flex justify-center">
              <p className="text-xs text-muted-foreground">Designed for Kylin OS</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
