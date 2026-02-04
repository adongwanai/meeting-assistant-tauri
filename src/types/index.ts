// Service Types
export interface ServiceInfo {
  name: string;
  url: string;
  service_type: 'ASR' | 'LLM';
  status: 'Online' | 'Offline' | 'Unstable';
}

// Meeting Types
export interface Meeting {
  id?: number;
  title: string;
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
