// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod database;
mod services;
mod models;
mod utils;
mod recorder;

use database::Database;
use services::service_discovery::ServiceDiscovery;
use recorder::AudioRecorder;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use chrono::{DateTime, Datelike, Local, NaiveDate, NaiveDateTime, TimeZone};
use base64::engine::general_purpose;
use base64::Engine;
use serde::{Deserialize, Serialize};
use simplelog::{ConfigBuilder, LevelFilter, WriteLogger};
use sysinfo::System;
use std::io::{Cursor, Read, Seek, SeekFrom};
use std::time::Duration;
use tauri::Manager;
use tauri::api::path;

// Single global recorder (simpler design)
static GLOBAL_RECORDER: once_cell::sync::Lazy<Mutex<Option<AudioRecorder>>> =
    once_cell::sync::Lazy::new(|| Mutex::new(None));

static RECORDING_ID: once_cell::sync::Lazy<Mutex<Option<String>>> =
    once_cell::sync::Lazy::new(|| Mutex::new(None));

static AUDIO_MONITOR_RUNNING: once_cell::sync::Lazy<AtomicBool> =
    once_cell::sync::Lazy::new(|| AtomicBool::new(false));

static MEETING_MONITOR_RUNNING: once_cell::sync::Lazy<AtomicBool> =
    once_cell::sync::Lazy::new(|| AtomicBool::new(false));
static MEETING_MONITOR_CONFIG: once_cell::sync::Lazy<Mutex<MeetingDetectionConfig>> =
    once_cell::sync::Lazy::new(|| Mutex::new(MeetingDetectionConfig::default()));
static MEETING_MONITOR_STATE: once_cell::sync::Lazy<Mutex<Option<MeetingDetectionEvent>>> =
    once_cell::sync::Lazy::new(|| Mutex::new(None));

fn init_logging(app: &tauri::App) -> std::path::PathBuf {
    let log_dir = app
        .path_resolver()
        .app_log_dir()
        .or_else(|| app.path_resolver().app_data_dir().map(|dir| dir.join("logs")))
        .unwrap_or_else(|| std::env::temp_dir().join("meeting-assistant-logs"));

    let _ = std::fs::create_dir_all(&log_dir);
    let log_path = log_dir.join("meeting-assistant.log");

    if let Ok(file) = std::fs::File::create(&log_path) {
        let mut config_builder = ConfigBuilder::new();
        let _ = config_builder.set_time_offset_to_local();
        let config = config_builder.build();
        let _ = WriteLogger::init(LevelFilter::Info, config, file);
        log::info!("Logger initialized");
    }

    log_path
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MeetingDetectionConfig {
    enabled: bool,
    meeting_apps: Vec<String>,
    calendar_ics_path: Option<String>,
    calendar_source: Option<String>,
    calendar_dbus_service: Option<String>,
    calendar_dbus_path: Option<String>,
    calendar_dbus_interface: Option<String>,
    calendar_dbus_method: Option<String>,
    poll_interval_seconds: u64,
}

impl Default for MeetingDetectionConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            meeting_apps: vec![
                "zoom".into(),
                "teams".into(),
                "tencent".into(),
                "meeting".into(),
                "feishu".into(),
                "dingtalk".into(),
                "weixin".into(),
                "wechat".into(),
                "voov".into(),
            ],
            calendar_ics_path: None,
            calendar_source: Some("ics".into()),
            calendar_dbus_service: None,
            calendar_dbus_path: None,
            calendar_dbus_interface: None,
            calendar_dbus_method: Some("GetSchedules".into()),
            poll_interval_seconds: 10,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct MeetingDetectionEvent {
    source: String,
    title: String,
    start_time: Option<String>,
    end_time: Option<String>,
}

fn start_audio_monitor(app: tauri::AppHandle) {
    if AUDIO_MONITOR_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }

    tauri::async_runtime::spawn(async move {
        loop {
            if !AUDIO_MONITOR_RUNNING.load(Ordering::SeqCst) {
                break;
            }

            let level = {
                let recorder_guard = GLOBAL_RECORDER.lock().unwrap();
                recorder_guard.as_ref().map(|recorder| recorder.get_audio_level() as f64).unwrap_or(0.0)
            };

            let _ = app.emit_all("audio-level", level);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    });
}

fn parse_ics_datetime(value: &str) -> Option<DateTime<Local>> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Local));
    }

    let normalized = trimmed.trim_end_matches('Z');
    if normalized.len() == 8 {
        if let Ok(date) = NaiveDate::parse_from_str(normalized, "%Y%m%d") {
            return Some(Local.from_local_datetime(&date.and_hms_opt(0, 0, 0)?).single()?);
        }
    }

    if let Ok(datetime) = NaiveDateTime::parse_from_str(normalized, "%Y%m%dT%H%M%S") {
        return Some(Local.from_local_datetime(&datetime).single()?);
    }

    None
}

fn detect_meeting_from_calendar(config: &MeetingDetectionConfig) -> Option<MeetingDetectionEvent> {
    let source = config.calendar_source.clone().unwrap_or_else(|| "ics".into());
    if source == "system" {
        if let Some(event) = detect_meeting_from_system_calendar(config) {
            return Some(event);
        }
    }

    let path = config.calendar_ics_path.as_ref()?;
    let content = std::fs::read_to_string(path).ok()?;
    let mut in_event = false;
    let mut summary: Option<String> = None;
    let mut start: Option<DateTime<Local>> = None;
    let mut end: Option<DateTime<Local>> = None;
    let now = Local::now();

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line == "BEGIN:VEVENT" {
            in_event = true;
            summary = None;
            start = None;
            end = None;
            continue;
        }
        if line == "END:VEVENT" {
            if in_event {
                if let (Some(start_time), Some(end_time)) = (&start, &end) {
                    if *start_time <= now && now <= *end_time {
                        return Some(MeetingDetectionEvent {
                            source: "calendar".into(),
                            title: summary.clone().unwrap_or_else(|| "会议".into()),
                            start_time: Some(start_time.to_rfc3339()),
                            end_time: Some(end_time.to_rfc3339()),
                        });
                    }
                }
            }
            in_event = false;
            continue;
        }
        if !in_event {
            continue;
        }
        if let Some((key, value)) = line.split_once(':') {
            let key = key.to_uppercase();
            if key.starts_with("SUMMARY") {
                summary = Some(value.trim().to_string());
            } else if key.starts_with("DTSTART") {
                start = parse_ics_datetime(value);
            } else if key.starts_with("DTEND") {
                end = parse_ics_datetime(value);
            }
        }
    }

    None
}

fn parse_calendar_json(payload: &str) -> Vec<serde_json::Value> {
    let trimmed = payload.trim();
    if trimmed.is_empty() {
        return vec![];
    }

    let json_text = if trimmed.starts_with('"') {
        serde_json::from_str::<String>(trimmed).unwrap_or_else(|_| trimmed.to_string())
    } else {
        trimmed.to_string()
    };

    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&json_text) {
        if let Some(array) = value.as_array() {
            return array.clone();
        }
        if let Some(array) = value.get("schedules").and_then(|v| v.as_array()) {
            return array.clone();
        }
        if let Some(array) = value.get("data").and_then(|v| v.as_array()) {
            return array.clone();
        }
    }

    vec![]
}

fn build_datetime_from_parts(
    year: i32,
    month: u32,
    day: u32,
    hour: u32,
    minute: u32,
) -> Option<DateTime<Local>> {
    let date = NaiveDate::from_ymd_opt(year, month, day)?;
    let time = date.and_hms_opt(hour, minute, 0)?;
    Local.from_local_datetime(&time).single()
}

#[cfg(target_os = "linux")]
fn detect_meeting_from_system_calendar(config: &MeetingDetectionConfig) -> Option<MeetingDetectionEvent> {
    let service = config.calendar_dbus_service.as_ref()?;
    let path = config.calendar_dbus_path.as_deref().unwrap_or("/");
    let interface = config
        .calendar_dbus_interface
        .as_deref()
        .unwrap_or(service);
    let method = config
        .calendar_dbus_method
        .as_deref()
        .unwrap_or("GetSchedules");

    let today = Local::now().date_naive();
    let output = std::process::Command::new("qdbus")
        .arg(service)
        .arg(path)
        .arg(format!("{}.{}", interface, method))
        .arg(today.year().to_string())
        .arg(today.month().to_string())
        .arg(today.day().to_string())
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let payload = String::from_utf8_lossy(&output.stdout);
    let now = Local::now();
    for entry in parse_calendar_json(&payload) {
        let start_year = entry.get("startYear")?.as_i64()? as i32;
        let start_month = entry.get("startMonth")?.as_i64()? as u32;
        let start_day = entry.get("startDay")?.as_i64()? as u32;
        let start_hour = entry.get("startHour")?.as_i64()? as u32;
        let start_minute = entry.get("startMinute")?.as_i64()? as u32;
        let end_year = entry.get("endYear")?.as_i64()? as i32;
        let end_month = entry.get("endMonth")?.as_i64()? as u32;
        let end_day = entry.get("endDay")?.as_i64()? as u32;
        let end_hour = entry.get("endHour")?.as_i64()? as u32;
        let end_minute = entry.get("endMinute")?.as_i64()? as u32;
        let content = entry.get("content").and_then(|v| v.as_str()).unwrap_or("会议");

        let start_time = build_datetime_from_parts(start_year, start_month, start_day, start_hour, start_minute)?;
        let end_time = build_datetime_from_parts(end_year, end_month, end_day, end_hour, end_minute)?;

        if start_time <= now && now <= end_time {
            return Some(MeetingDetectionEvent {
                source: "calendar".into(),
                title: content.to_string(),
                start_time: Some(start_time.to_rfc3339()),
                end_time: Some(end_time.to_rfc3339()),
            });
        }
    }

    None
}

#[cfg(not(target_os = "linux"))]
fn detect_meeting_from_system_calendar(_config: &MeetingDetectionConfig) -> Option<MeetingDetectionEvent> {
    None
}

fn detect_meeting_from_apps(config: &MeetingDetectionConfig) -> Option<MeetingDetectionEvent> {
    let keywords = if config.meeting_apps.is_empty() {
        MeetingDetectionConfig::default().meeting_apps
    } else {
        config.meeting_apps.clone()
    };
    let keywords: Vec<String> = keywords.into_iter().map(|k| k.to_lowercase()).collect();

    if let Some((active_app, window_title)) = detect_active_window() {
        let active_lower = active_app.to_lowercase();
        if let Some(keyword) = keywords.iter().find(|keyword| active_lower.contains(*keyword)) {
            return Some(MeetingDetectionEvent {
                source: "app".into(),
                title: if window_title.is_empty() {
                    format!("{} 会议", keyword)
                } else {
                    window_title
                },
                start_time: None,
                end_time: None,
            });
        }
    }

    let mut system = System::new_all();
    system.refresh_processes();

    for process in system.processes().values() {
        let name = process.name().to_lowercase();
        if let Some(keyword) = keywords.iter().find(|keyword| name.contains(*keyword)) {
            return Some(MeetingDetectionEvent {
                source: "app".into(),
                title: format!("{} 会议", keyword),
                start_time: None,
                end_time: None,
            });
        }
    }

    None
}

fn detect_active_window() -> Option<(String, String)> {
    #[cfg(target_os = "macos")]
    {
        let app_name = std::process::Command::new("osascript")
            .arg("-e")
            .arg("tell application \"System Events\" to get name of first process whose frontmost is true")
            .output()
            .ok()
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .map(|value| value.trim().to_string())?;

        let window_title = std::process::Command::new("osascript")
            .arg("-e")
            .arg("tell application \"System Events\" to tell (first process whose frontmost is true) to get name of first window")
            .output()
            .ok()
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .unwrap_or_default();

        return Some((app_name, window_title.trim().to_string()));
    }

    #[cfg(target_os = "linux")]
    {
        let app_name = std::process::Command::new("xdotool")
            .arg("getwindowfocus")
            .arg("getwindowname")
            .output()
            .ok()
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .map(|value| value.trim().to_string())?;
        return Some((app_name.clone(), app_name));
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        None
    }
}

fn start_meeting_monitor(app: tauri::AppHandle) {
    if MEETING_MONITOR_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }

    tauri::async_runtime::spawn(async move {
        loop {
            if !MEETING_MONITOR_RUNNING.load(Ordering::SeqCst) {
                break;
            }

            let config = MEETING_MONITOR_CONFIG.lock().unwrap().clone();
            if !config.enabled {
                MEETING_MONITOR_RUNNING.store(false, Ordering::SeqCst);
                break;
            }

            let calendar_event = detect_meeting_from_calendar(&config);
            let app_event = detect_meeting_from_apps(&config);
            let detected = calendar_event.or(app_event);

            {
                let mut state = MEETING_MONITOR_STATE.lock().unwrap();
                match (&detected, &*state) {
                    (Some(event), None) => {
                        let _ = app.emit_all("meeting-detected", event);
                        *state = Some(event.clone());
                    }
                    (Some(event), Some(existing)) if event != existing => {
                        let _ = app.emit_all("meeting-ended", existing);
                        let _ = app.emit_all("meeting-detected", event);
                        *state = Some(event.clone());
                    }
                    (None, Some(existing)) => {
                        let _ = app.emit_all("meeting-ended", existing);
                        *state = None;
                    }
                    _ => {}
                }
            }

            tokio::time::sleep(Duration::from_secs(config.poll_interval_seconds)).await;
        }
    });
}

// Service Discovery Commands
#[tauri::command]
async fn discover_local_services() -> Result<Vec<models::ServiceInfo>, String> {
    let discovery = ServiceDiscovery::new();
    discovery.discover_all().await
}

// Meeting Commands
#[tauri::command]
async fn get_meetings() -> Result<Vec<models::Meeting>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_all_meetings().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_meetings_overview() -> Result<Vec<models::Meeting>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_meeting_overviews().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_meeting(id: i64) -> Result<models::Meeting, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_meeting(id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_meeting(meeting: models::Meeting) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.save_meeting(meeting).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_meeting(id: i64) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.delete_meeting(id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_meetings(query: String) -> Result<Vec<models::Meeting>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.search_meetings(&query).map_err(|e| e.to_string())
}

// Recording Commands
#[tauri::command]
async fn get_recordings() -> Result<Vec<models::Recording>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_all_recordings().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_recordings_overview() -> Result<Vec<models::Recording>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_recording_overviews().map_err(|e| e.to_string())
}

#[tauri::command]
fn log_event(message: String) {
    log::info!("{}", message);
    println!("{}", message);
}

#[tauri::command]
async fn get_recording(id: i64) -> Result<models::Recording, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_recording(id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_recording(recording: models::Recording) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.save_recording(recording).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_recording(id: i64) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.delete_recording(id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_transcription(id: i64, transcript: String) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.update_transcription(id, &transcript).map_err(|e| e.to_string())
}

// Audio Recording Commands
#[tauri::command]
async fn list_audio_devices() -> Result<Vec<String>, String> {
    AudioRecorder::list_devices().map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_recording(session_id: String, app: tauri::AppHandle) -> Result<(), String> {
    // Stop any existing recording first
    {
        let recorder_guard = GLOBAL_RECORDER.lock().unwrap();
        let id_guard = RECORDING_ID.lock().unwrap();

        if recorder_guard.is_some() {
            drop(recorder_guard);
            drop(id_guard);
            let _ = stop_recording_internal(&app);
        }
    }

    let mut recorder = AudioRecorder::new();
    recorder.start().map_err(|e| e.to_string())?;

    let mut recorder_guard = GLOBAL_RECORDER.lock().unwrap();
    let mut id_guard = RECORDING_ID.lock().unwrap();

    *recorder_guard = Some(recorder);
    *id_guard = Some(session_id);

    start_audio_monitor(app);

    Ok(())
}

#[tauri::command]
async fn get_audio_level(_session_id: String) -> Result<f64, String> {
    let recorder_guard = GLOBAL_RECORDER.lock().unwrap();
    if let Some(ref recorder) = *recorder_guard {
        Ok(recorder.get_audio_level() as f64)
    } else {
        Ok(0.0)
    }
}

#[tauri::command]
async fn stop_recording(_session_id: String, app: tauri::AppHandle) -> Result<String, String> {
    stop_recording_internal(&app)
}

fn stop_recording_internal(app: &tauri::AppHandle) -> Result<String, String> {
    let mut recorder_guard = GLOBAL_RECORDER.lock().unwrap();
    let mut id_guard = RECORDING_ID.lock().unwrap();

    if let Some(mut recorder) = recorder_guard.take() {
        let session_id = id_guard.take().unwrap_or_default();
        let audio_data = recorder.stop().map_err(|e| e.to_string())?;

        let base_dir = path::app_data_dir(&app.config())
            .ok_or("Failed to get app data directory")?;
        let recordings_dir = base_dir.join("recordings");
        std::fs::create_dir_all(&recordings_dir).map_err(|e| e.to_string())?;

        let recording_path = recordings_dir.join(format!("recording_{}.wav", session_id));
        std::fs::write(&recording_path, audio_data).map_err(|e| e.to_string())?;
        AUDIO_MONITOR_RUNNING.store(false, Ordering::SeqCst);
        Ok(recording_path.to_string_lossy().to_string())
    } else {
        AUDIO_MONITOR_RUNNING.store(false, Ordering::SeqCst);
        Err("No active recording".to_string())
    }
}

#[tauri::command]
async fn pause_recording(_session_id: String) -> Result<(), String> {
    let mut recorder_guard = GLOBAL_RECORDER.lock().unwrap();
    if let Some(ref mut recorder) = *recorder_guard {
        recorder.pause().map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("No active recording".to_string())
    }
}

#[tauri::command]
async fn resume_recording(_session_id: String) -> Result<(), String> {
    let mut recorder_guard = GLOBAL_RECORDER.lock().unwrap();
    if let Some(ref mut recorder) = *recorder_guard {
        recorder.resume().map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("No active recording".to_string())
    }
}

// Tag Commands
#[tauri::command]
async fn get_tags() -> Result<Vec<models::Tag>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_all_tags().map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_tag(tag: models::Tag) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.create_tag(tag).map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_tag(id: i64, tag: models::Tag) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.update_tag(id, tag).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_tag(id: i64) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.delete_tag(id).map_err(|e| e.to_string())
}

// Template Commands
#[tauri::command]
async fn get_templates() -> Result<Vec<models::Template>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_all_templates().map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_template(template: models::Template) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.create_template(template).map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_template(id: i64, template: models::Template) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.update_template(id, template).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_template(id: i64) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.delete_template(id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_meeting_from_template(template_id: i64) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.create_meeting_from_template(template_id).map_err(|e| e.to_string())
}

// Action Item Commands
#[tauri::command]
async fn get_all_action_items() -> Result<Vec<models::ActionItem>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_all_action_items().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_upcoming_action_items(days: i64) -> Result<Vec<models::ActionItem>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_upcoming_action_items(days).map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_action_item(item: models::ActionItem) -> Result<i64, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.create_action_item(item).map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_action_item(id: i64, updates: serde_json::Value) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.update_action_item(id, updates).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_action_item(id: i64) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.delete_action_item(id).map_err(|e| e.to_string())
}

// Settings Commands
#[tauri::command]
async fn get_settings() -> Result<serde_json::Value, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.get_settings().map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_settings(settings: serde_json::Value) -> Result<(), String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    db.update_settings(settings).map_err(|e| e.to_string())
}

// Meeting Detection Commands
#[tauri::command]
async fn start_meeting_detection(config: MeetingDetectionConfig, app: tauri::AppHandle) -> Result<(), String> {
    {
        let mut stored = MEETING_MONITOR_CONFIG.lock().unwrap();
        *stored = config.clone();
    }

    if !config.enabled {
        MEETING_MONITOR_RUNNING.store(false, Ordering::SeqCst);
        let mut state = MEETING_MONITOR_STATE.lock().unwrap();
        *state = None;
        return Ok(());
    }

    start_meeting_monitor(app);
    Ok(())
}

#[tauri::command]
async fn stop_meeting_detection() -> Result<(), String> {
    MEETING_MONITOR_RUNNING.store(false, Ordering::SeqCst);
    let mut state = MEETING_MONITOR_STATE.lock().unwrap();
    *state = None;
    Ok(())
}

// Transcription Commands
#[tauri::command]
async fn transcribe_audio(
    recording_id: i64,
    asr_url: String,
    chunk_seconds: Option<u32>,
) -> Result<String, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    let recording = db.get_recording(recording_id).map_err(|e| e.to_string())?;
    
    // Read audio file
    let mut audio_bytes = std::fs::read(&recording.audio_path)
        .map_err(|e| format!("Failed to read audio file: {}", e))?;
    repair_legacy_wav(&recording.audio_path, &mut audio_bytes);
    
    let file_name = std::path::Path::new(&recording.audio_path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("audio.wav")
        .to_string();

    let chunk_seconds = chunk_seconds.unwrap_or(0);
    if chunk_seconds == 0 {
        let transcript = call_asr_service(&asr_url, audio_bytes, &file_name, true).await?;
        db.update_transcription(recording_id, &transcript).map_err(|e| e.to_string())?;
        return Ok(transcript);
    }

    let chunk_seconds = chunk_seconds.max(5);
    let (sample_rate, channels, samples) = read_wav_samples(&audio_bytes)?;
    let chunk_samples = sample_rate as usize * channels as usize * chunk_seconds as usize;
    let total_chunks = if chunk_samples == 0 {
        1
    } else {
        (samples.len() + chunk_samples - 1) / chunk_samples
    };

    if total_chunks <= 1 {
        let transcript = call_asr_service(&asr_url, audio_bytes, &file_name, true).await?;
        db.update_transcription(recording_id, &transcript).map_err(|e| e.to_string())?;
        return Ok(transcript);
    }

    let progress_path = progress_file_path(&recording.audio_path);
    let mut start_chunk = 0usize;
    let mut transcript_acc = String::new();

    if let Ok(progress_text) = std::fs::read_to_string(&progress_path) {
        if let Ok(progress) = serde_json::from_str::<TranscriptionProgress>(&progress_text) {
            start_chunk = progress.next_chunk.min(total_chunks);
            transcript_acc = progress.transcript;
        }
    }

    for chunk_index in start_chunk..total_chunks {
        let start = chunk_index * chunk_samples;
        let end = ((chunk_index + 1) * chunk_samples).min(samples.len());
        let chunk_bytes = build_wav_bytes(&samples[start..end], sample_rate, channels)?;

        match call_asr_service(&asr_url, chunk_bytes, &file_name, true).await {
            Ok(chunk_text) => {
                let chunk_text = chunk_text.trim();
                if !chunk_text.is_empty() {
                    if !transcript_acc.is_empty() {
                        transcript_acc.push('\n');
                    }
                    transcript_acc.push_str(chunk_text);
                }

                let progress = TranscriptionProgress {
                    next_chunk: chunk_index + 1,
                    transcript: transcript_acc.clone(),
                };
                let _ = std::fs::write(&progress_path, serde_json::to_string(&progress).unwrap_or_default());
                db.update_transcription_status(recording_id, &transcript_acc, "partial")
                    .map_err(|e| e.to_string())?;
            }
            Err(error) => {
                let progress = TranscriptionProgress {
                    next_chunk: chunk_index,
                    transcript: transcript_acc.clone(),
                };
                let _ = std::fs::write(&progress_path, serde_json::to_string(&progress).unwrap_or_default());
                db.update_transcription_status(recording_id, &transcript_acc, "partial")
                    .map_err(|e| e.to_string())?;
                return Err(format!("{} (已保存进度，可继续转录)", error));
            }
        }
    }

    let _ = std::fs::remove_file(&progress_path);
    db.update_transcription(recording_id, &transcript_acc).map_err(|e| e.to_string())?;
    Ok(transcript_acc)
}

fn repair_legacy_wav(file_path: &str, file_contents: &mut Vec<u8>) {
    let mut repaired = false;
    if file_contents.len() > 16
        && &file_contents[0..4] == b"RIFF"
        && &file_contents[12..16] == b"WAVE"
        && &file_contents[8..12] != b"WAVE"
    {
        file_contents.drain(8..12);
        repaired = true;
    }

    if repaired {
        if let Err(err) = std::fs::write(file_path, &file_contents) {
            eprintln!("Failed to repair audio file {}: {}", file_path, err);
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct TranscriptionProgress {
    next_chunk: usize,
    transcript: String,
}

fn progress_file_path(audio_path: &str) -> std::path::PathBuf {
    std::path::Path::new(audio_path).with_extension("progress.json")
}

fn read_wav_samples(audio_bytes: &[u8]) -> Result<(u32, u16, Vec<i16>), String> {
    let cursor = Cursor::new(audio_bytes);
    let mut reader = hound::WavReader::new(cursor)
        .map_err(|e| format!("Failed to parse WAV: {}", e))?;
    let spec = reader.spec();

    let samples: Result<Vec<i16>, _> = match spec.sample_format {
        hound::SampleFormat::Int => reader.samples::<i16>().collect(),
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .map(|s| s.map(|value| (value.clamp(-1.0, 1.0) * i16::MAX as f32) as i16))
            .collect(),
    };
    let samples = samples.map_err(|e| format!("Failed to read samples: {}", e))?;

    Ok((spec.sample_rate, spec.channels, samples))
}

fn build_wav_bytes(samples: &[i16], sample_rate: u32, channels: u16) -> Result<Vec<u8>, String> {
    let mut cursor = Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    {
        let mut writer = hound::WavWriter::new(&mut cursor, spec)
            .map_err(|e| format!("Failed to write WAV: {}", e))?;
        for sample in samples {
            writer.write_sample(*sample)
                .map_err(|e| format!("Failed to write sample: {}", e))?;
        }
        writer.finalize().map_err(|e| format!("Failed to finalize WAV: {}", e))?;
    }
    Ok(cursor.into_inner())
}

fn normalize_loose_json(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if !(trimmed.starts_with('{') || trimmed.starts_with('[')) {
        return None;
    }

    let mut result = String::with_capacity(trimmed.len());
    let mut in_single = false;
    let mut in_double = false;
    let mut escape = false;

    for ch in trimmed.chars() {
        if escape {
            result.push(ch);
            escape = false;
            continue;
        }
        if ch == '\\' {
            result.push(ch);
            escape = true;
            continue;
        }
        if ch == '"' && !in_single {
            in_double = !in_double;
            result.push(ch);
            continue;
        }
        if ch == '\'' && !in_double {
            in_single = !in_single;
            result.push('"');
            continue;
        }
        result.push(ch);
    }

    let normalized = result
        .replace(": None", ": null")
        .replace(": True", ": true")
        .replace(": False", ": false");

    Some(normalized)
}

async fn call_asr_service(
    asr_url: &str,
    audio_bytes: Vec<u8>,
    file_name: &str,
    return_structured: bool,
) -> Result<String, String> {
    let client = reqwest::Client::new();
    let audio_part = reqwest::multipart::Part::bytes(audio_bytes.clone())
        .file_name(file_name.to_string())
        .mime_str("audio/wav")
        .map_err(|e| format!("Failed to build audio part: {}", e))?;
    let file_part = reqwest::multipart::Part::bytes(audio_bytes)
        .file_name(file_name.to_string())
        .mime_str("audio/wav")
        .map_err(|e| format!("Failed to build audio part: {}", e))?;
    let form = reqwest::multipart::Form::new()
        .part("audio", audio_part)
        .part("file", file_part);

    let response = client
        .post(asr_url)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("ASR service error: {}", e))?;
    let status = response.status();
    let response_text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read ASR response: {}", e))?;
    if !status.is_success() {
        return Err(format!("ASR service returned error: {} - {}", status, response_text));
    }

    let mut normalized_text = response_text.clone();
    let result: serde_json::Value = match serde_json::from_str(&response_text) {
        Ok(value) => value,
        Err(_) => {
            if let Some(normalized) = normalize_loose_json(&response_text) {
                if let Ok(value) = serde_json::from_str(&normalized) {
                    normalized_text = normalized;
                    value
                } else {
                    return Ok(response_text);
                }
            } else {
                return Ok(response_text);
            }
        }
    };

    let has_array = |value: &serde_json::Value, key: &str| {
        value
            .get(key)
            .and_then(|value| value.as_array())
            .map(|segments| !segments.is_empty())
            .unwrap_or(false)
    };

    let has_segments_in = |value: &serde_json::Value| {
        has_array(value, "segments")
            || has_array(value, "utterances")
            || has_array(value, "results")
            || has_array(value, "items")
            || has_array(value, "conversation")
            || has_array(value, "conversation_list")
            || has_array(value, "conversationList")
            || has_array(value, "speaker_segments")
            || has_array(value, "diarization")
    };

    let has_segments = has_segments_in(&result)
        || result.get("data").map(has_segments_in).unwrap_or(false)
        || result.get("result").map(has_segments_in).unwrap_or(false)
        || result.get("output").map(has_segments_in).unwrap_or(false)
        || result.as_array().map(|segments| !segments.is_empty()).unwrap_or(false);

    fn join_segments(segments: &[serde_json::Value]) -> String {
        segments
            .iter()
            .filter_map(|segment| {
                segment.get("text")
                    .and_then(|value| value.as_str())
                    .or_else(|| segment.get("sentence").and_then(|value| value.as_str()))
                    .or_else(|| segment.get("content").and_then(|value| value.as_str()))
                    .or_else(|| segment.get("transcript").and_then(|value| value.as_str()))
            })
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn extract_text(value: &serde_json::Value) -> Option<String> {
        if let Some(text) = value.get("text").and_then(|value| value.as_str()) {
            return Some(text.to_string());
        }
        if let Some(text) = value.get("transcript").and_then(|value| value.as_str()) {
            return Some(text.to_string());
        }
        if let Some(text) = value.get("sentence").and_then(|value| value.as_str()) {
            return Some(text.to_string());
        }
        if let Some(text) = value.pointer("/result/text").and_then(|value| value.as_str()) {
            return Some(text.to_string());
        }
        if let Some(text) = value.pointer("/data/text").and_then(|value| value.as_str()) {
            return Some(text.to_string());
        }
        for key in [
            "segments",
            "utterances",
            "results",
            "items",
            "conversation",
            "conversation_list",
            "conversationList",
            "speaker_segments",
            "diarization",
        ] {
            if let Some(items) = value.get(key).and_then(|value| value.as_array()) {
                let joined = join_segments(items);
                if !joined.is_empty() {
                    return Some(joined);
                }
            }
        }
        for key in ["data", "result", "output"] {
            if let Some(nested) = value.get(key) {
                if let Some(text) = extract_text(nested) {
                    return Some(text);
                }
            }
        }
        if let Some(array_value) = value.as_array() {
            let joined = join_segments(array_value);
            if !joined.is_empty() {
                return Some(joined);
            }
        }
        None
    }

    if return_structured && has_segments {
        return Ok(normalized_text);
    }

    let transcript = extract_text(&result)
        .unwrap_or_else(|| normalized_text.clone());
    Ok(transcript)
}

// Audio File Commands
#[tauri::command]
async fn prepare_audio_file(file_path: String) -> Result<(), String> {
    use std::path::Path;

    if !Path::new(&file_path).exists() {
        return Err(format!("Audio file not found: {}", file_path));
    }

    let mut file_contents = std::fs::read(&file_path)
        .map_err(|e| format!("Failed to read audio file {}: {}", file_path, e))?;
    repair_legacy_wav(&file_path, &mut file_contents);
    Ok(())
}

#[tauri::command]
async fn read_audio_file(file_path: String) -> Result<String, String> {
    use std::fs;
    use std::path::Path;
    use base64::{Engine as _, engine::general_purpose};

    // Check if file exists
    if !Path::new(&file_path).exists() {
        return Err(format!("Audio file not found: {}", file_path));
    }

    // Read file contents with size limit
    let mut file_contents = fs::read(&file_path)
        .map_err(|e| format!("Failed to read audio file {}: {}", file_path, e))?;

    repair_legacy_wav(&file_path, &mut file_contents);

    // Check file size (limit to 50MB to avoid memory issues)
    const MAX_SIZE: usize = 50 * 1024 * 1024; // 50MB
    if file_contents.len() > MAX_SIZE {
        return Err(format!("Audio file too large: {} bytes (max: {} bytes)", file_contents.len(), MAX_SIZE));
    }

    // Encode to base64
    let base64_string = general_purpose::STANDARD.encode(&file_contents);

    Ok(base64_string)
}

#[tauri::command]
fn get_audio_file_size(file_path: String) -> Result<u64, String> {
    let metadata = std::fs::metadata(&file_path)
        .map_err(|e| format!("Failed to read file metadata {}: {}", file_path, e))?;
    Ok(metadata.len())
}

#[tauri::command]
fn read_audio_file_chunk(file_path: String, offset: u64, length: u64) -> Result<String, String> {
    let mut file = std::fs::File::open(&file_path)
        .map_err(|e| format!("Failed to open audio file {}: {}", file_path, e))?;
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| format!("Failed to seek audio file {}: {}", file_path, e))?;

    let mut buffer = vec![0u8; length as usize];
    let bytes_read = file
        .read(&mut buffer)
        .map_err(|e| format!("Failed to read audio file {}: {}", file_path, e))?;
    buffer.truncate(bytes_read);

    let base64_string = general_purpose::STANDARD.encode(&buffer);
    Ok(base64_string)
}

#[tauri::command]
async fn get_audio_duration(file_path: String) -> Result<f64, String> {
    use std::path::Path;
    use symphonia::core::codecs::DecoderOptions;
    use symphonia::core::formats::FormatOptions;
    use symphonia::core::io::MediaSourceStream;
    use symphonia::core::meta::MetadataOptions;
    use symphonia::core::probe::Hint;

    if !Path::new(&file_path).exists() {
        return Err(format!("Audio file not found: {}", file_path));
    }

    let file = std::fs::File::open(&file_path)
        .map_err(|e| format!("Failed to open audio file {}: {}", file_path, e))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = Path::new(&file_path).extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("Failed to probe audio file: {}", e))?;
    let mut format = probed.format;
    let track = format
        .default_track()
        .ok_or_else(|| "No default audio track".to_string())?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();

    if let Some(n_frames) = codec_params.n_frames {
        if let Some(sample_rate) = codec_params.sample_rate {
            if sample_rate > 0 {
                return Ok(n_frames as f64 / sample_rate as f64);
            }
        }
    }

    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| format!("Failed to create decoder: {}", e))?;

    let sample_rate = codec_params.sample_rate.unwrap_or(0) as f64;
    if sample_rate == 0.0 {
        return Err("Missing sample rate".to_string());
    }

    let mut total_frames: u64 = 0;
    loop {
        match format.next_packet() {
            Ok(packet) => {
                if packet.track_id() != track_id {
                    continue;
                }
                if let Ok(audio_buf) = decoder.decode(&packet) {
                    total_frames += audio_buf.frames() as u64;
                }
            }
            Err(err) => {
                if matches!(err, symphonia::core::errors::Error::IoError(_)) {
                    break;
                }
                if let symphonia::core::errors::Error::ResetRequired = err {
                    decoder = symphonia::default::get_codecs()
                        .make(&codec_params, &DecoderOptions::default())
                        .map_err(|e| format!("Failed to reset decoder: {}", e))?;
                    continue;
                }
                break;
            }
        }
    }

    Ok(total_frames as f64 / sample_rate)
}

// LLM Commands
#[tauri::command]
async fn generate_summary(
    transcript: String,
    llm_url: String,
) -> Result<String, String> {
    let client = reqwest::Client::new();
    let body = serde_json::json!({
        "messages": [
            {
                "role": "user",
                "content": format!("请为以下会议记录生成一个简洁的摘要（不超过500字）：\n\n{}", transcript)
            }
        ]
    });
    
    let response = client
        .post(&llm_url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("LLM service error: {}", e))?
        .error_for_status()
        .map_err(|e| format!("LLM service returned error: {}", e))?;
    
    let result: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse LLM response: {}", e))?;
    
    let content = result["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string();
    
    Ok(content)
}

#[tauri::command]
async fn generate_llm_content(prompt: String, llm_url: String) -> Result<String, String> {
    let client = reqwest::Client::new();
    let body = serde_json::json!({
        "messages": [
            {
                "role": "user",
                "content": prompt
            }
        ]
    });

    let response = client
        .post(&llm_url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("LLM service error: {}", e))?
        .error_for_status()
        .map_err(|e| format!("LLM service returned error: {}", e))?;

    let result: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse LLM response: {}", e))?;

    let content = result["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string();

    Ok(content)
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let log_path = init_logging(app);
            println!("Log file: {}", log_path.display());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            discover_local_services,
            get_meetings,
            get_meetings_overview,
            get_meeting,
            save_meeting,
            delete_meeting,
            search_meetings,
            get_recordings,
            get_recordings_overview,
            get_recording,
            save_recording,
            delete_recording,
            update_transcription,
            log_event,
            list_audio_devices,
            start_recording,
            stop_recording,
            pause_recording,
            resume_recording,
            get_audio_level,
            get_tags,
            create_tag,
            update_tag,
            delete_tag,
            get_templates,
            create_template,
            update_template,
            delete_template,
            create_meeting_from_template,
            get_all_action_items,
            get_upcoming_action_items,
            create_action_item,
            update_action_item,
            delete_action_item,
            get_settings,
            update_settings,
            start_meeting_detection,
            stop_meeting_detection,
            transcribe_audio,
            generate_summary,
            generate_llm_content,
            prepare_audio_file,
            read_audio_file,
            get_audio_file_size,
            read_audio_file_chunk,
            get_audio_duration,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
