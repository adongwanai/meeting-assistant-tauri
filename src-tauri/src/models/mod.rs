use serde::{Deserialize, Serialize};

// Service Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceInfo {
    pub name: String,
    pub url: String,
    pub service_type: ServiceType,
    pub status: ServiceStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum ServiceType {
    #[serde(rename = "asr")]
    ASR,
    #[serde(rename = "llm")]
    LLM,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum ServiceStatus {
    #[serde(rename = "online")]
    Online,
    #[serde(rename = "offline")]
    Offline,
    #[serde(rename = "unstable")]
    Unstable,
}

// Meeting Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeetingAttendee {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Meeting {
    pub id: Option<i64>,
    pub title: String,
    pub meeting_time: Option<String>,
    #[serde(default)]
    pub attendees: Vec<MeetingAttendee>,
    pub transcript: String,
    pub summary: Option<String>,
    pub segments_summary: Option<String>,
    pub keypoints: Option<String>,
    pub action_items: Option<Vec<ActionItem>>,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionItem {
    pub id: Option<i64>,
    pub meeting_id: Option<i64>,
    pub content: String,
    pub assignee: Option<String>,
    pub due_date: Option<String>,
    pub priority: String,
    pub status: String,
    pub created_at: String,
}

// Recording Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Recording {
    pub id: Option<i64>,
    pub title: String,
    pub audio_path: String,
    pub duration: f64,
    pub transcript: Option<String>,
    pub transcription_status: String,
    pub created_at: String,
}

// Tag Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: Option<i64>,
    pub name: String,
    pub color: String,
}

// Template Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Template {
    pub id: Option<i64>,
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub default_tags: Vec<String>,
    pub default_todos: Vec<String>,
}

// Task Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: Option<i64>,
    pub task_type: TaskType,
    pub status: TaskStatus,
    pub progress: i32,
    pub data: serde_json::Value,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum TaskType {
    #[serde(rename = "recording")]
    Recording,
    #[serde(rename = "transcribing")]
    Transcribing,
    #[serde(rename = "summarizing")]
    Summarizing,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum TaskStatus {
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "running")]
    Running,
    #[serde(rename = "completed")]
    Completed,
    #[serde(rename = "failed")]
    Failed,
}

// ASR Service Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeOptions {
    pub language: Option<String>,
    pub task: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptResult {
    pub text: String,
    pub segments: Vec<TranscriptSegment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub text: String,
    pub speaker: Option<String>,
    pub start: f64,
    pub end: f64,
}

// LLM Service Models
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatResponse {
    pub content: String,
    pub finish_reason: Option<String>,
}
