// Utility functions for the Tauri backend
use chrono::{DateTime, Utc};

pub fn now_iso8601() -> String {
    let now: DateTime<Utc> = Utc::now();
    now.to_rfc3339()
}

pub fn format_duration(seconds: f64) -> String {
    let hours = (seconds / 3600.0) as i32;
    let minutes = ((seconds % 3600.0) / 60.0) as i32;
    let secs = (seconds % 60.0) as i32;
    format!("{:02}:{:02}:{:02}", hours, minutes, secs)
}
