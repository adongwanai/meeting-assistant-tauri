// Service Types
export interface ServiceInfo {
  name: string;
  url: string;
  service_type: 'ASR' | 'LLM';
  status: 'Online' | 'Offline' | 'Unstable';
}

// Meeting Types
export interface MeetingAttendee {
  name: string;
  email: string;
}

export interface Meeting {
  id?: number;
  title: string;
  meeting_time?: string;
  attendees?: MeetingAttendee[];
  transcript: string;
  summary?: string;
  segments_summary?: string;
  keypoints?: string;
  action_items?: ActionItem[];
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ActionItem {
  id?: number;
  meeting_id?: number;
  content: string;
  assignee?: string;
  due_date?: string;
  priority: string;
  status: string;
  created_at: string;
}

export type CreateActionItem = Omit<ActionItem, 'id'>;

// Recording Types
export interface Recording {
  id?: number;
  title: string;
  audio_path: string;
  duration: number;
  transcript?: string;
  transcription_status: string;
  created_at: string;
}

// Template Types
export interface Template {
  id?: number;
  name: string;
  description?: string;
  icon?: string;
  default_tags: string[];
  default_todos: string[];
}

// Tag Types
export interface Tag {
  id?: number;
  name: string;
  color: string;
}

// Task Types
export interface Task {
  id?: number;
  task_type: 'Recording' | 'Transcribing' | 'Summarizing';
  status: 'Pending' | 'Running' | 'Completed' | 'Failed';
  progress: number;
  data: any;
  error_message?: string;
  created_at: string;
  updated_at: string;
}

// AI API Types
export interface AIMeetingActionItem {
  id?: number;
  content: string;
  assignee?: string;
  due_date?: string;
  priority: string;
  status: string;
}

export interface AIMeetingListItem {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  summary: string;
  key_points: string[];
  action_items: AIMeetingActionItem[];
  tags: string[];
}

export interface AIMeetingDetail {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  summary: string;
  key_points: string[];
  segments_summary: string;
  transcript: string;
  action_items: AIMeetingActionItem[];
  tags: string[];
  duration: number;
  audio_path: string;
}

export interface AIMeetingsResponse {
  success: boolean;
  data: {
    meetings: AIMeetingListItem[];
    total: number;
  };
}

export interface AIMeetingDetailResponse {
  success: boolean;
  data: AIMeetingDetail;
}

export interface AIExportMeetingResponse {
  success: boolean;
  data: {
    content: string;
  };
}

export interface LaunchMeetingAssistantResponse {
  platform: string;
  command: string;
}

export interface DingVerseShareResponse {
  success: boolean;
  platform: string;
  uuid: string;
  from: string;
  stdout: string;
}
