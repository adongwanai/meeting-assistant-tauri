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
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, TimeZone};
use base64::engine::general_purpose;
use base64::Engine;
use serde::{Deserialize, Serialize};
use simplelog::{ConfigBuilder, LevelFilter, WriteLogger};
use sysinfo::System;
use std::io::{Cursor, Read, Seek, SeekFrom};
use std::time::Duration;
use tauri::Emitter;
use tauri::Manager;
use tauri::Url;

#[cfg(target_os = "linux")]
use chrono::Datelike;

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
static PENDING_DEEP_LINK_RECORD: once_cell::sync::Lazy<Mutex<Option<DeepLinkRecordPayload>>> =
    once_cell::sync::Lazy::new(|| Mutex::new(None));

const SUPPORTED_TEMPLATE_IDS: [&str; 6] = [
    "weekly",
    "review",
    "alignment",
    "client",
    "retrospective",
    "blank",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeepLinkAttendee {
    name: String,
    email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeepLinkRecordPayload {
    title: Option<String>,
    template: Option<String>,
    meeting_time: Option<String>,
    attendees: Option<Vec<DeepLinkAttendee>>,
    auto_transcribe: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GetMeetingsAiRequest {
    start_date: Option<String>,
    end_date: Option<String>,
    tags: Option<Vec<String>>,
    has_summary: Option<bool>,
    limit: Option<usize>,
    offset: Option<usize>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SearchMeetingsAiRequest {
    query: String,
    limit: Option<usize>,
    offset: Option<usize>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ExportFormat {
    Json,
    Markdown,
}

#[derive(Debug, Clone, Serialize)]
struct AiResponse<T> {
    success: bool,
    data: T,
}

#[derive(Debug, Clone, Serialize)]
struct AiMeetingsData {
    meetings: Vec<AiMeetingListItem>,
    total: usize,
}

#[derive(Debug, Clone, Serialize)]
struct AiExportData {
    content: String,
}

#[derive(Debug, Clone, Serialize)]
struct AiMeetingListItem {
    id: i64,
    title: String,
    created_at: String,
    updated_at: String,
    summary: String,
    key_points: Vec<String>,
    action_items: Vec<AiActionItem>,
    tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
struct AiMeetingDetail {
    id: i64,
    title: String,
    created_at: String,
    updated_at: String,
    summary: String,
    key_points: Vec<String>,
    segments_summary: String,
    transcript: String,
    action_items: Vec<AiActionItem>,
    tags: Vec<String>,
    duration: i64,
    audio_path: String,
}

#[derive(Debug, Clone, Serialize)]
struct AiActionItem {
    id: Option<i64>,
    content: String,
    assignee: Option<String>,
    due_date: Option<String>,
    priority: String,
    status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchMeetingAssistantResult {
    platform: String,
    command: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DingVerseShareResult {
    success: bool,
    platform: String,
    uuid: String,
    from: String,
    stdout: String,
}

fn is_supported_template_id(template_id: &str) -> bool {
    SUPPORTED_TEMPLATE_IDS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(template_id))
}

fn default_title_for_template(template_id: &str) -> Option<&'static str> {
    match template_id {
        "weekly" => Some("周例会"),
        "review" => Some("项目评审"),
        "alignment" => Some("需求对齐"),
        "client" => Some("客户沟通"),
        "retrospective" => Some("复盘会议"),
        "blank" => Some("新会议"),
        _ => None,
    }
}

fn parse_bool_query(value: &str) -> Option<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" => Some(true),
        "false" | "0" | "no" => Some(false),
        _ => None,
    }
}

fn is_record_deep_link(url: &Url) -> bool {
    if url.scheme() != "meeting-assistant" {
        return false;
    }

    if url
        .host_str()
        .map(|value| value.eq_ignore_ascii_case("record"))
        .unwrap_or(false)
    {
        return true;
    }

    url.path().trim_matches('/').eq_ignore_ascii_case("record")
}

fn parse_record_deep_link(url: &str) -> Option<DeepLinkRecordPayload> {
    let parsed = Url::parse(url).ok()?;
    if !is_record_deep_link(&parsed) {
        return None;
    }

    let mut title: Option<String> = None;
    let mut template: Option<String> = None;
    let mut meeting_time: Option<String> = None;
    let mut attendees: Option<Vec<DeepLinkAttendee>> = None;
    let mut auto_transcribe = false;

    for (key, value) in parsed.query_pairs() {
        match key.as_ref() {
            "title" => {
                let normalized = value.trim().to_string();
                if !normalized.is_empty() {
                    title = Some(normalized);
                }
            }
            "template" => {
                let normalized = value.trim().to_ascii_lowercase();
                if is_supported_template_id(&normalized) {
                    template = Some(normalized);
                }
            }
            "meetingTime" => {
                let normalized = value.trim().to_string();
                if !normalized.is_empty() {
                    meeting_time = Some(normalized);
                }
            }
            "attendees" => {
                if let Ok(parsed_attendees) = serde_json::from_str::<Vec<DeepLinkAttendee>>(value.as_ref()) {
                    let normalized = parsed_attendees
                        .into_iter()
                        .map(|item| DeepLinkAttendee {
                            name: item.name.trim().to_string(),
                            email: item.email.trim().to_string(),
                        })
                        .filter(|item| !item.name.is_empty() || !item.email.is_empty())
                        .collect::<Vec<_>>();
                    if !normalized.is_empty() {
                        attendees = Some(normalized);
                    }
                }
            }
            "autoTranscribe" => {
                if let Some(parsed_value) = parse_bool_query(value.as_ref()) {
                    auto_transcribe = parsed_value;
                }
            }
            _ => {}
        }
    }

    if title.is_none() {
        if let Some(template_id) = template.as_deref() {
            title = default_title_for_template(template_id).map(|value| value.to_string());
        }
    }

    Some(DeepLinkRecordPayload {
        title,
        template,
        meeting_time,
        attendees,
        auto_transcribe,
    })
}

fn queue_deep_link_record(payload: DeepLinkRecordPayload) {
    let mut guard = PENDING_DEEP_LINK_RECORD.lock().unwrap();
    *guard = Some(payload);
}

fn emit_deep_link_record(app: &tauri::AppHandle, payload: DeepLinkRecordPayload) {
    queue_deep_link_record(payload.clone());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit("deep-link-record", payload);
}

fn take_pending_deep_link_record() -> Option<DeepLinkRecordPayload> {
    let mut guard = PENDING_DEEP_LINK_RECORD.lock().unwrap();
    guard.take()
}

fn parse_iso_date(input: &str) -> Option<NaiveDate> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }

    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").ok()
}

fn parse_datetime_date(input: &str) -> Option<NaiveDate> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return Some(date);
    }

    if let Ok(datetime) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(datetime.naive_local().date());
    }

    if let Ok(datetime) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(datetime.date());
    }

    if trimmed.len() >= 10 {
        return NaiveDate::parse_from_str(&trimmed[..10], "%Y-%m-%d").ok();
    }

    None
}

fn parse_key_points(input: Option<&String>) -> Vec<String> {
    let Some(raw) = input else {
        return Vec::new();
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    if let Ok(points) = serde_json::from_str::<Vec<String>>(trimmed) {
        return points
            .into_iter()
            .map(|point| point.trim().to_string())
            .filter(|point| !point.is_empty())
            .collect();
    }

    trimmed
        .lines()
        .map(|line| {
            line.trim()
                .trim_start_matches('-')
                .trim_start_matches('*')
                .trim()
                .to_string()
        })
        .filter(|line| !line.is_empty())
        .collect()
}

fn to_ai_action_item(item: &models::ActionItem) -> AiActionItem {
    AiActionItem {
        id: item.id,
        content: item.content.clone(),
        assignee: item.assignee.clone(),
        due_date: item.due_date.clone(),
        priority: item.priority.clone(),
        status: item.status.clone(),
    }
}

fn run_system_command(command: &str, args: &[String]) -> Result<std::process::Output, String> {
    std::process::Command::new(command)
        .args(args)
        .output()
        .map_err(|error| format!("Failed to execute {}: {}", command, error))
}

fn command_preview(command: &str, args: &[String]) -> String {
    let mut parts = vec![command.to_string()];
    parts.extend(args.iter().cloned());
    parts.join(" ")
}

fn ensure_command_success(
    command: &str,
    args: &[String],
    output: &std::process::Output,
) -> Result<(), String> {
    if output.status.success() {
        return Ok(());
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if stderr.is_empty() {
        Err(format!(
            "Command failed: {} (exit status: {})",
            command_preview(command, args),
            output.status
        ))
    } else {
        Err(format!(
            "Command failed: {} (exit status: {}) - {}",
            command_preview(command, args),
            output.status,
            stderr
        ))
    }
}

#[cfg(target_os = "linux")]
fn set_ukui_dnd(enabled: bool) -> Result<(), String> {
    let command = "dbus-send".to_string();
    let args = vec![
        "--session".to_string(),
        "--print-reply".to_string(),
        "--type=method_call".to_string(),
        "--dest=org.ukui.Framework".to_string(),
        "/org/ukui/Framework/Notifications".to_string(),
        "org.ukui.Framework.Notifications.Control.SetDND".to_string(),
        format!("boolean:{}", if enabled { "true" } else { "false" }),
    ];

    let output = run_system_command(&command, &args)?;
    ensure_command_success(&command, &args, &output)
}

#[cfg(not(target_os = "linux"))]
fn set_ukui_dnd(_enabled: bool) -> Result<(), String> {
    Ok(())
}

fn init_logging(app: &tauri::App) -> std::path::PathBuf {
    let log_dir = app
        .path()
        .app_log_dir()
        .or_else(|_| app.path().app_data_dir().map(|dir| dir.join("logs")))
        .unwrap_or_else(|_| std::env::temp_dir().join("meeting-assistant-logs"));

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

            let _ = app.emit("audio-level", level);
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

#[cfg(target_os = "linux")]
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

#[cfg(target_os = "linux")]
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
                        let _ = app.emit("meeting-detected", event);
                        *state = Some(event.clone());
                    }
                    (Some(event), Some(existing)) if event != existing => {
                        let _ = app.emit("meeting-ended", existing);
                        let _ = app.emit("meeting-detected", event);
                        *state = Some(event.clone());
                    }
                    (None, Some(existing)) => {
                        let _ = app.emit("meeting-ended", existing);
                        *state = None;
                    }
                    _ => {}
                }
            }

            tokio::time::sleep(Duration::from_secs(config.poll_interval_seconds)).await;
        }
    });
}

fn build_action_item_map(items: Vec<models::ActionItem>) -> HashMap<i64, Vec<models::ActionItem>> {
    let mut by_meeting: HashMap<i64, Vec<models::ActionItem>> = HashMap::new();
    for item in items {
        if let Some(meeting_id) = item.meeting_id {
            by_meeting.entry(meeting_id).or_default().push(item);
        }
    }
    by_meeting
}

fn find_related_recording(
    meeting: &models::Meeting,
    recordings: &[models::Recording],
) -> Option<models::Recording> {
    recordings
        .iter()
        .find(|recording| recording.title.trim() == meeting.title.trim())
        .cloned()
}

fn to_ai_meeting_list_item(
    meeting: &models::Meeting,
    action_items_by_meeting: &HashMap<i64, Vec<models::ActionItem>>,
) -> AiMeetingListItem {
    let meeting_id = meeting.id.unwrap_or_default();
    let action_items = action_items_by_meeting
        .get(&meeting_id)
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(to_ai_action_item)
        .collect::<Vec<_>>();

    AiMeetingListItem {
        id: meeting_id,
        title: meeting.title.clone(),
        created_at: meeting.created_at.clone(),
        updated_at: meeting.updated_at.clone(),
        summary: meeting.summary.clone().unwrap_or_default(),
        key_points: parse_key_points(meeting.keypoints.as_ref()),
        action_items,
        tags: meeting.tags.clone(),
    }
}

fn build_ai_meeting_detail(db: &Database, id: i64) -> Result<AiMeetingDetail, String> {
    let meeting = db.get_meeting(id).map_err(|e| e.to_string())?;
    let all_action_items = db.get_all_action_items().map_err(|e| e.to_string())?;
    let all_recordings = db.get_all_recordings().unwrap_or_default();
    let action_items_by_meeting = build_action_item_map(all_action_items);

    let action_items = action_items_by_meeting
        .get(&id)
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(to_ai_action_item)
        .collect::<Vec<_>>();

    let recording = find_related_recording(&meeting, &all_recordings);
    let duration = recording
        .as_ref()
        .map(|value| value.duration.round() as i64)
        .unwrap_or(0);
    let audio_path = recording
        .as_ref()
        .map(|value| value.audio_path.clone())
        .unwrap_or_default();

    Ok(AiMeetingDetail {
        id: meeting.id.unwrap_or_default(),
        title: meeting.title,
        created_at: meeting.created_at,
        updated_at: meeting.updated_at,
        summary: meeting.summary.unwrap_or_default(),
        key_points: parse_key_points(meeting.keypoints.as_ref()),
        segments_summary: meeting.segments_summary.unwrap_or_default(),
        transcript: meeting.transcript,
        action_items,
        tags: meeting.tags,
        duration,
        audio_path,
    })
}

fn should_keep_meeting(
    meeting: &models::Meeting,
    start_date: Option<NaiveDate>,
    end_date: Option<NaiveDate>,
    has_summary: bool,
    filter_tags: &[String],
) -> bool {
    if has_summary && meeting.summary.clone().unwrap_or_default().trim().is_empty() {
        return false;
    }

    if start_date.is_some() || end_date.is_some() {
        let Some(created_date) = parse_datetime_date(&meeting.created_at) else {
            return false;
        };
        if let Some(start) = start_date {
            if created_date < start {
                return false;
            }
        }
        if let Some(end) = end_date {
            if created_date > end {
                return false;
            }
        }
    }

    if !filter_tags.is_empty() {
        let matched = meeting.tags.iter().any(|tag| {
            filter_tags
                .iter()
                .any(|needle| tag.trim().eq_ignore_ascii_case(needle.trim()))
        });
        if !matched {
            return false;
        }
    }

    true
}

fn build_markdown_export(detail: &AiMeetingDetail) -> String {
    let mut lines = vec![
        format!("# {}", detail.title),
        String::new(),
        format!("- ID: {}", detail.id),
        format!("- 创建时间: {}", detail.created_at),
        format!("- 更新时间: {}", detail.updated_at),
        format!("- 时长(秒): {}", detail.duration),
        format!("- 音频路径: {}", detail.audio_path),
        String::new(),
    ];

    if !detail.tags.is_empty() {
        lines.push(format!("- 标签: {}", detail.tags.join(", ")));
        lines.push(String::new());
    }

    lines.push("## 会议摘要".to_string());
    lines.push(if detail.summary.is_empty() {
        "（无）".to_string()
    } else {
        detail.summary.clone()
    });
    lines.push(String::new());

    lines.push("## 关键要点".to_string());
    if detail.key_points.is_empty() {
        lines.push("- （无）".to_string());
    } else {
        for point in &detail.key_points {
            lines.push(format!("- {}", point));
        }
    }
    lines.push(String::new());

    lines.push("## 分段总结".to_string());
    lines.push(if detail.segments_summary.is_empty() {
        "（无）".to_string()
    } else {
        detail.segments_summary.clone()
    });
    lines.push(String::new());

    lines.push("## 转录全文".to_string());
    lines.push(if detail.transcript.is_empty() {
        "（无）".to_string()
    } else {
        detail.transcript.clone()
    });
    lines.push(String::new());

    lines.push("## 行动项".to_string());
    if detail.action_items.is_empty() {
        lines.push("- （无）".to_string());
    } else {
        for item in &detail.action_items {
            lines.push(format!(
                "- [{}] {} | 负责人: {} | 截止: {} | 优先级: {}",
                item.status,
                item.content,
                item.assignee.clone().unwrap_or_else(|| "未指定".to_string()),
                item.due_date.clone().unwrap_or_else(|| "未指定".to_string()),
                item.priority
            ));
        }
    }

    lines.join("\n")
}

// Integration Commands
#[tauri::command]
async fn launch_meeting_assistant(url: Option<String>) -> Result<LaunchMeetingAssistantResult, String> {
    let target = url
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "meeting-assistant://record".to_string());

    let (command, args) = if cfg!(target_os = "macos") {
        ("open".to_string(), vec![target])
    } else if cfg!(target_os = "linux") {
        ("xdg-open".to_string(), vec![target])
    } else if cfg!(target_os = "windows") {
        (
            "cmd".to_string(),
            vec![
                "/C".to_string(),
                "start".to_string(),
                "".to_string(),
                target,
            ],
        )
    } else {
        return Err(format!("Unsupported platform: {}", std::env::consts::OS));
    };

    let output = run_system_command(&command, &args)?;
    ensure_command_success(&command, &args, &output)?;

    Ok(LaunchMeetingAssistantResult {
        platform: std::env::consts::OS.to_string(),
        command: command_preview(&command, &args),
    })
}

#[tauri::command]
async fn share_to_dingverse(
    content: String,
    from: Option<String>,
    uuid: Option<String>,
) -> Result<DingVerseShareResult, String> {
    if !cfg!(target_os = "linux") {
        return Err("share_to_dingverse is only supported on Linux".to_string());
    }

    let content = content.trim().to_string();
    if content.is_empty() {
        return Err("content is required".to_string());
    }

    let from = from
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "Kylin".to_string());
    let uuid = uuid
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let command = "dbus-send".to_string();
    let args = vec![
        "--session".to_string(),
        "--print-reply".to_string(),
        "--type=method_call".to_string(),
        "--dest=com.dingdao.dbus.desktopBaseInterface".to_string(),
        "/com/dingdao/dbus/desktopBaseInterface".to_string(),
        "com.dingdao.dbus.desktopBaseInterface.startAvatar".to_string(),
        format!("string:{}", uuid),
        format!("string:{}", from),
        format!("string:{}", content),
    ];

    let output = run_system_command(&command, &args)?;
    ensure_command_success(&command, &args, &output)?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();

    Ok(DingVerseShareResult {
        success: true,
        platform: std::env::consts::OS.to_string(),
        uuid,
        from,
        stdout,
    })
}

// Deep Link Commands
#[tauri::command]
async fn handle_deep_link(url: String, app: tauri::AppHandle) -> Result<(), String> {
    let payload = parse_record_deep_link(&url)
        .ok_or_else(|| "Unsupported deep link".to_string())?;
    emit_deep_link_record(&app, payload);
    Ok(())
}

#[tauri::command]
async fn consume_pending_deep_link_record() -> Result<Option<DeepLinkRecordPayload>, String> {
    Ok(take_pending_deep_link_record())
}

// AI-friendly Meeting API Commands
#[allow(non_snake_case)]
#[tauri::command]
async fn get_meetings_ai(
    startDate: Option<String>,
    endDate: Option<String>,
    tags: Option<Vec<String>>,
    hasSummary: Option<bool>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<AiResponse<AiMeetingsData>, String> {
    let request = GetMeetingsAiRequest {
        start_date: startDate,
        end_date: endDate,
        tags,
        has_summary: hasSummary,
        limit,
        offset,
    };

    let start_date = request.start_date.as_deref().and_then(parse_iso_date);
    let end_date = request.end_date.as_deref().and_then(parse_iso_date);
    let filter_tags = request
        .tags
        .unwrap_or_default()
        .into_iter()
        .map(|tag| tag.trim().to_string())
        .filter(|tag| !tag.is_empty())
        .collect::<Vec<_>>();
    let has_summary = request.has_summary.unwrap_or(false);
    let limit = request.limit.unwrap_or(50).min(200);
    let offset = request.offset.unwrap_or(0);

    let db = Database::new().map_err(|e| e.to_string())?;
    let mut meetings = db.get_all_meetings().map_err(|e| e.to_string())?;
    let action_items_by_meeting = build_action_item_map(
        db.get_all_action_items().unwrap_or_default(),
    );

    meetings.retain(|meeting| {
        should_keep_meeting(meeting, start_date, end_date, has_summary, &filter_tags)
    });

    let total = meetings.len();
    let meetings = meetings
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|meeting| to_ai_meeting_list_item(&meeting, &action_items_by_meeting))
        .collect::<Vec<_>>();

    Ok(AiResponse {
        success: true,
        data: AiMeetingsData { meetings, total },
    })
}

#[tauri::command]
async fn get_meeting_for_ai(id: i64) -> Result<AiResponse<AiMeetingDetail>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    let data = build_ai_meeting_detail(&db, id)?;
    Ok(AiResponse {
        success: true,
        data,
    })
}

#[allow(non_snake_case)]
#[tauri::command]
async fn search_meetings_ai(
    query: String,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<AiResponse<AiMeetingsData>, String> {
    let request = SearchMeetingsAiRequest {
        query,
        limit,
        offset,
    };
    let query = request.query.trim().to_string();
    let limit = request.limit.unwrap_or(20).min(100);
    let offset = request.offset.unwrap_or(0);
    if query.is_empty() {
        return Ok(AiResponse {
            success: true,
            data: AiMeetingsData {
                meetings: vec![],
                total: 0,
            },
        });
    }

    let db = Database::new().map_err(|e| e.to_string())?;
    let meetings = db.search_meetings(&query).map_err(|e| e.to_string())?;
    let action_items_by_meeting = build_action_item_map(
        db.get_all_action_items().unwrap_or_default(),
    );

    let total = meetings.len();
    let meetings = meetings
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|meeting| to_ai_meeting_list_item(&meeting, &action_items_by_meeting))
        .collect::<Vec<_>>();

    Ok(AiResponse {
        success: true,
        data: AiMeetingsData { meetings, total },
    })
}

#[tauri::command]
async fn export_meeting(id: i64, format: ExportFormat) -> Result<AiResponse<AiExportData>, String> {
    let db = Database::new().map_err(|e| e.to_string())?;
    let detail = build_ai_meeting_detail(&db, id)?;

    let content = match format {
        ExportFormat::Json => serde_json::to_string_pretty(&detail).map_err(|e| e.to_string())?,
        ExportFormat::Markdown => build_markdown_export(&detail),
    };

    Ok(AiResponse {
        success: true,
        data: AiExportData { content },
    })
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

        let base_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data directory: {}", e))?;
        let recordings_dir = base_dir.join("recordings");
        std::fs::create_dir_all(&recordings_dir).map_err(|e| e.to_string())?;

        let recording_path = recordings_dir.join(format!("recording_{}.wav", session_id));
        std::fs::write(&recording_path, audio_data).map_err(|e| e.to_string())?;
        AUDIO_MONITOR_RUNNING.store(false, Ordering::SeqCst);

        if let Err(error) = set_ukui_dnd(false) {
            log::warn!("Failed to disable UKUI DND after recording stop: {}", error);
        }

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
fn normalize_optional_text(value: Option<String>) -> Option<String> {
    value.and_then(|raw| {
        let trimmed = raw.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    })
}

fn resolve_llm_request_url(raw_url: &str) -> String {
    let trimmed = raw_url.trim();
    let Ok(mut parsed) = Url::parse(trimmed) else {
        return trimmed.to_string();
    };

    let normalized_path = parsed.path().trim_end_matches('/').to_string();
    if normalized_path.ends_with("/chat/completions") {
        return parsed.to_string();
    }

    if normalized_path.ends_with("/v1") {
        parsed.set_path(&format!("{}/chat/completions", normalized_path));
        return parsed.to_string();
    }

    trimmed.to_string()
}

async fn request_llm_content(
    prompt: String,
    llm_url: String,
    llm_model: Option<String>,
    llm_api_key: Option<String>,
) -> Result<String, String> {
    let client = reqwest::Client::new();
    let mut body = serde_json::json!({
        "messages": [
            {
                "role": "user",
                "content": prompt
            }
        ]
    });

    if let Some(model) = normalize_optional_text(llm_model) {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("model".into(), serde_json::Value::String(model));
        }
    }

    let request_url = resolve_llm_request_url(&llm_url);
    let mut request = client.post(&request_url).json(&body);
    if let Some(api_key) = normalize_optional_text(llm_api_key) {
        request = request.bearer_auth(api_key);
    }

    let response = request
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LlmConnectionTestResult {
    success: bool,
    message: String,
    response_preview: Option<String>,
}

#[tauri::command]
async fn test_llm_connection(
    llm_url: String,
    llm_model: Option<String>,
    llm_api_key: Option<String>,
) -> Result<LlmConnectionTestResult, String> {
    let model = normalize_optional_text(llm_model);
    let api_key = normalize_optional_text(llm_api_key);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let mut body = serde_json::json!({
        "messages": [
            {
                "role": "user",
                "content": "请只回复OK"
            }
        ]
    });
    if let Some(model_name) = model {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("model".into(), serde_json::Value::String(model_name));
        }
    }

    let request_url = resolve_llm_request_url(&llm_url);
    let mut request = client.post(&request_url).json(&body);
    if let Some(key) = api_key {
        request = request.bearer_auth(key);
    }

    let response = request
        .send()
        .await
        .map_err(|e| format!("LLM service error: {}", e))?;
    let status = response.status();
    let response_text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read LLM response: {}", e))?;
    if !status.is_success() {
        let preview: String = response_text.chars().take(240).collect();
        let suffix = if response_text.chars().count() > 240 { "..." } else { "" };
        return Err(format!(
            "LLM service returned {}: {}{}",
            status.as_u16(),
            preview.trim(),
            suffix
        ));
    }

    let result: serde_json::Value = serde_json::from_str(&response_text)
        .map_err(|e| format!("Failed to parse LLM response: {}", e))?;
    let content = result["choices"][0]["message"]["content"]
        .as_str()
        .or_else(|| result["choices"][0]["text"].as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let response_preview = if content.is_empty() {
        None
    } else {
        Some(content.chars().take(120).collect())
    };
    let message = if response_preview.is_some() {
        format!("LLM 服务连通成功（{}）", request_url)
    } else {
        format!("LLM 服务请求成功，但返回内容为空（{}）", request_url)
    };

    Ok(LlmConnectionTestResult {
        success: true,
        message,
        response_preview,
    })
}

#[tauri::command]
async fn generate_summary(
    transcript: String,
    llm_url: String,
    llm_model: Option<String>,
    llm_api_key: Option<String>,
) -> Result<String, String> {
    let prompt = format!("请为以下会议记录生成一个简洁的摘要（不超过500字）：\n\n{}", transcript);
    request_llm_content(prompt, llm_url, llm_model, llm_api_key).await
}

#[tauri::command]
async fn generate_llm_content(
    prompt: String,
    llm_url: String,
    llm_model: Option<String>,
    llm_api_key: Option<String>,
) -> Result<String, String> {
    request_llm_content(prompt, llm_url, llm_model, llm_api_key).await
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let log_path = init_logging(app);
            println!("Log file: {}", log_path.display());

            for argument in std::env::args() {
                if !argument.starts_with("meeting-assistant://") {
                    continue;
                }
                if let Some(payload) = parse_record_deep_link(&argument) {
                    emit_deep_link_record(&app.handle(), payload);
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            launch_meeting_assistant,
            share_to_dingverse,
            handle_deep_link,
            consume_pending_deep_link_record,
            discover_local_services,
            get_meetings_ai,
            get_meeting_for_ai,
            search_meetings_ai,
            export_meeting,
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
            test_llm_connection,
            prepare_audio_file,
            read_audio_file,
            get_audio_file_size,
            read_audio_file_chunk,
            get_audio_duration,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
