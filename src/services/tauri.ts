import { invoke } from '@tauri-apps/api/tauri';
import type { 
  Meeting, 
  Recording, 
  ActionItem, 
  ServiceInfo,
  Template,
  Tag,
} from '../types';

export const meetingService = {
  getAll: () => invoke<Meeting[]>('get_meetings'),
  getById: (id: number) => invoke<Meeting>('get_meeting', { id }),
  save: (meeting: Meeting) => invoke<number>('save_meeting', { meeting }),
  delete: (id: number) => invoke('delete_meeting', { id }),
  search: (query: string) => invoke<Meeting[]>('search_meetings', { query }),
};

export const recordingService = {
  getAll: () => invoke<Recording[]>('get_recordings'),
  getById: (id: number) => invoke<Recording>('get_recording', { id }),
  save: (recording: Recording) => invoke<number>('save_recording', { recording }),
  delete: (id: number) => invoke('delete_recording', { id }),
  updateTranscription: (id: number, transcript: string) => 
    invoke('update_transcription', { id, transcript }),
  transcribe: (recordingId: number, asrUrl: string, chunkSeconds?: number) =>
    invoke<string>('transcribe_audio', { recordingId, asrUrl, chunkSeconds }),
};

export const audioService = {
  listDevices: () => invoke<string[]>('list_audio_devices'),
  startRecording: (sessionId: string) => invoke('start_recording', { sessionId }),
  stopRecording: (sessionId: string) => invoke<string>('stop_recording', { sessionId }),
  pauseRecording: (sessionId: string) => invoke('pause_recording', { sessionId }),
  resumeRecording: (sessionId: string) => invoke('resume_recording', { sessionId }),
};

export const actionService = {
  getAll: () => invoke<ActionItem[]>('get_all_action_items'),
  create: (item: ActionItem) => invoke<number>('create_action_item', { item }),
  update: (id: number, updates: any) => invoke('update_action_item', { id, updates }),
  delete: (id: number) => invoke('delete_action_item', { id }),
};

export const templateService = {
  getAll: () => invoke<Template[]>('get_templates'),
  create: (template: Template) => invoke<number>('create_template', { template }),
  update: (id: number, template: Template) => invoke('update_template', { id, template }),
  delete: (id: number) => invoke('delete_template', { id }),
};

export const tagService = {
  getAll: () => invoke<Tag[]>('get_tags'),
  create: (tag: Tag) => invoke<number>('create_tag', { tag }),
  update: (id: number, tag: Tag) => invoke('update_tag', { id, tag }),
  delete: (id: number) => invoke('delete_tag', { id }),
};

export const settingsService = {
  get: () => invoke<any>('get_settings'),
  update: (settings: any) => invoke('update_settings', { settings }),
  discoverServices: () => invoke<ServiceInfo[]>('discover_local_services'),
};

export const llmService = {
  generateSummary: (transcript: string, llmUrl: string) =>
    invoke<string>('generate_summary', { transcript, llmUrl }),
  generateContent: (prompt: string, llmUrl: string) =>
    invoke<string>('generate_llm_content', { prompt, llmUrl }),
};
