use rusqlite::{Connection, Result as SqliteResult};
use anyhow::Result;
use crate::models::{Meeting, ActionItem, Recording};

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn new() -> Result<Self> {
        let conn = Connection::open("meeting_assistant.db")?;
        let db = Database { conn };
        db.initialize_schema()?;
        Ok(db)
    }

    fn initialize_schema(&self) -> SqliteResult<()> {
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS meetings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                meeting_time TEXT,
                attendees TEXT DEFAULT '[]',
                transcript TEXT NOT NULL DEFAULT '',
                summary TEXT,
                segments_summary TEXT,
                keypoints TEXT,
                tags TEXT DEFAULT '[]',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )",
            [],
        )?;
        self.ensure_meeting_columns()?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS action_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                meeting_id INTEGER,
                content TEXT NOT NULL,
                assignee TEXT,
                due_date TEXT,
                priority TEXT DEFAULT 'medium',
                status TEXT DEFAULT 'pending',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS recordings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                audio_path TEXT NOT NULL,
                duration REAL DEFAULT 0,
                transcript TEXT,
                transcription_status TEXT DEFAULT 'pending',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                color TEXT DEFAULT '#3B82F6'
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS templates (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT,
                icon TEXT,
                default_tags TEXT DEFAULT '[]',
                default_todos TEXT DEFAULT '[]'
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_type TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                progress INTEGER DEFAULT 0,
                data TEXT NOT NULL,
                error_message TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )",
            [],
        )?;

        self.ensure_default_templates()?;
        Ok(())
    }

    fn ensure_meeting_columns(&self) -> SqliteResult<()> {
        let alter_statements = [
            "ALTER TABLE meetings ADD COLUMN meeting_time TEXT",
            "ALTER TABLE meetings ADD COLUMN attendees TEXT DEFAULT '[]'",
        ];

        for statement in alter_statements {
            match self.conn.execute(statement, []) {
                Ok(_) => {}
                Err(error) => {
                    let error_text = error.to_string();
                    if error_text.contains("duplicate column name") {
                        continue;
                    }
                    return Err(error);
                }
            }
        }

        Ok(())
    }

    fn ensure_default_templates(&self) -> SqliteResult<()> {
        let _ = self.conn.execute(
            "DELETE FROM templates WHERE id NOT IN (SELECT MIN(id) FROM templates GROUP BY name)",
            [],
        );

        let presets = vec![
            (
                "周例会",
                "团队每周进展同步与风险跟进",
                vec!["例会", "进展", "风险"],
                vec![
                    "同步上周关键进展",
                    "确认本周优先事项",
                    "记录风险与阻塞",
                ],
            ),
            (
                "项目评审",
                "里程碑评审与决策会议",
                vec!["评审", "项目", "决策"],
                vec![
                    "回顾项目目标与范围",
                    "评估当前进展与风险",
                    "确认下一步决策",
                ],
            ),
            (
                "需求对齐",
                "需求澄清、范围与优先级确认",
                vec!["需求", "对齐", "规划"],
                vec![
                    "确认业务背景与目标",
                    "澄清范围与优先级",
                    "确定验收标准",
                ],
            ),
            (
                "客户沟通",
                "销售/客户会议记录",
                vec!["客户", "销售", "跟进"],
                vec![
                    "总结客户核心诉求",
                    "确认解决方案与下一步",
                    "安排跟进时间",
                ],
            ),
            (
                "复盘会议",
                "阶段复盘与改进行动",
                vec!["复盘", "改进", "行动"],
                vec![
                    "总结完成情况",
                    "梳理问题与原因",
                    "输出改进行动项",
                ],
            ),
        ];

        for (name, description, tags, todos) in presets {
            let existing: i64 = self.conn.query_row(
                "SELECT COUNT(*) FROM templates WHERE name = ?1",
                [name],
                |row| row.get(0),
            )?;
            if existing > 0 {
                continue;
            }

            let tags_json = serde_json::to_string(&tags).unwrap_or_default();
            let todos_json = serde_json::to_string(&todos).unwrap_or_default();
            self.conn.execute(
                "INSERT INTO templates (name, description, icon, default_tags, default_todos)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![name, description, "", tags_json, todos_json],
            )?;
        }

        Ok(())
    }

    // Meetings
    pub fn get_all_meetings(&self) -> Result<Vec<Meeting>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, meeting_time, attendees, transcript, summary, segments_summary, keypoints, tags, created_at, updated_at
             FROM meetings ORDER BY created_at DESC"
        )?;

        let meetings = stmt.query_map([], |row| {
            let attendees_raw: Option<String> = row.get(3)?;
            Ok(Meeting {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                meeting_time: row.get(2)?,
                attendees: attendees_raw
                    .as_deref()
                    .and_then(|raw| serde_json::from_str(raw).ok())
                    .unwrap_or_default(),
                transcript: row.get(4)?,
                summary: row.get(5)?,
                segments_summary: row.get(6)?,
                keypoints: row.get(7)?,
                action_items: None,
                tags: serde_json::from_str(row.get::<_, String>(8)?.as_str())
                    .unwrap_or_default(),
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(meetings.into_iter().map(|m| m).collect())
    }

    pub fn get_meeting_overviews(&self) -> Result<Vec<Meeting>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, meeting_time, attendees, summary, segments_summary, keypoints, tags, created_at, updated_at
             FROM meetings ORDER BY created_at DESC"
        )?;

        let meetings = stmt.query_map([], |row| {
            let attendees_raw: Option<String> = row.get(3)?;
            Ok(Meeting {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                meeting_time: row.get(2)?,
                attendees: attendees_raw
                    .as_deref()
                    .and_then(|raw| serde_json::from_str(raw).ok())
                    .unwrap_or_default(),
                transcript: String::new(),
                summary: row.get(4)?,
                segments_summary: row.get(5)?,
                keypoints: row.get(6)?,
                action_items: None,
                tags: serde_json::from_str(row.get::<_, String>(7)?.as_str())
                    .unwrap_or_default(),
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(meetings.into_iter().map(|m| m).collect())
    }

    pub fn get_meeting(&self, id: i64) -> Result<Meeting> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, meeting_time, attendees, transcript, summary, segments_summary, keypoints, tags, created_at, updated_at
             FROM meetings WHERE id = ?"
        )?;

        let meeting = stmt.query_row([id], |row| {
            let attendees_raw: Option<String> = row.get(3)?;
            Ok(Meeting {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                meeting_time: row.get(2)?,
                attendees: attendees_raw
                    .as_deref()
                    .and_then(|raw| serde_json::from_str(raw).ok())
                    .unwrap_or_default(),
                transcript: row.get(4)?,
                summary: row.get(5)?,
                segments_summary: row.get(6)?,
                keypoints: row.get(7)?,
                action_items: None,
                tags: serde_json::from_str(row.get::<_, String>(8)?.as_str())
                    .unwrap_or_default(),
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
            })
        })?;

        Ok(meeting)
    }

    pub fn save_meeting(&self, meeting: Meeting) -> Result<i64> {
        let tags_json = serde_json::to_string(&meeting.tags)?;
        let attendees_json = serde_json::to_string(&meeting.attendees).unwrap_or_else(|_| "[]".to_string());

        if let Some(id) = meeting.id {
            self.conn.execute(
                "UPDATE meetings SET title = ?, meeting_time = ?, attendees = ?, transcript = ?, summary = ?, segments_summary = ?, 
                 keypoints = ?, tags = ?, updated_at = datetime('now') WHERE id = ?",
                [
                    &meeting.title,
                    &meeting.meeting_time.unwrap_or_default(),
                    &attendees_json,
                    &meeting.transcript,
                    &meeting.summary.unwrap_or_default(),
                    &meeting.segments_summary.unwrap_or_default(),
                    &meeting.keypoints.unwrap_or_default(),
                    &tags_json,
                    &id.to_string(),
                ],
            )?;
            Ok(id)
        } else {
            self.conn.execute(
                "INSERT INTO meetings (title, meeting_time, attendees, transcript, summary, segments_summary, keypoints, tags) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    &meeting.title,
                    &meeting.meeting_time.unwrap_or_default(),
                    &attendees_json,
                    &meeting.transcript,
                    &meeting.summary.unwrap_or_default(),
                    &meeting.segments_summary.unwrap_or_default(),
                    &meeting.keypoints.unwrap_or_default(),
                    &tags_json,
                ],
            )?;
            Ok(self.conn.last_insert_rowid())
        }
    }

    pub fn delete_meeting(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM meetings WHERE id = ?", [id])?;
        Ok(())
    }

    pub fn search_meetings(&self, query: &str) -> Result<Vec<Meeting>> {
        let pattern = format!("%{}%", query);
        let mut stmt = self.conn.prepare(
            "SELECT id, title, meeting_time, attendees, transcript, summary, segments_summary, keypoints, tags, created_at, updated_at
             FROM meetings 
             WHERE title LIKE ? OR transcript LIKE ? OR summary LIKE ?
             ORDER BY created_at DESC"
        )?;

        let meetings = stmt.query_map([&pattern, &pattern, &pattern], |row| {
            let attendees_raw: Option<String> = row.get(3)?;
            Ok(Meeting {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                meeting_time: row.get(2)?,
                attendees: attendees_raw
                    .as_deref()
                    .and_then(|raw| serde_json::from_str(raw).ok())
                    .unwrap_or_default(),
                transcript: row.get(4)?,
                summary: row.get(5)?,
                segments_summary: row.get(6)?,
                keypoints: row.get(7)?,
                action_items: None,
                tags: serde_json::from_str(row.get::<_, String>(8)?.as_str())
                    .unwrap_or_default(),
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(meetings.into_iter().map(|m| m).collect())
    }

    // Recordings
    pub fn get_all_recordings(&self) -> Result<Vec<Recording>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, audio_path, duration, transcript, transcription_status, created_at 
             FROM recordings ORDER BY created_at DESC"
        )?;

        let recordings = stmt.query_map([], |row| {
            Ok(Recording {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                audio_path: row.get(2)?,
                duration: row.get(3)?,
                transcript: row.get(4)?,
                transcription_status: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(recordings.into_iter().map(|r| r).collect())
    }

    pub fn get_recording_overviews(&self) -> Result<Vec<Recording>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, audio_path, duration, transcription_status, created_at 
             FROM recordings ORDER BY created_at DESC"
        )?;

        let recordings = stmt.query_map([], |row| {
            Ok(Recording {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                audio_path: row.get(2)?,
                duration: row.get(3)?,
                transcript: None,
                transcription_status: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(recordings.into_iter().map(|r| r).collect())
    }

    pub fn get_recording(&self, id: i64) -> Result<Recording> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, audio_path, duration, transcript, transcription_status, created_at 
             FROM recordings WHERE id = ?"
        )?;

        let recording = stmt.query_row([id], |row| {
            Ok(Recording {
                id: Some(row.get(0)?),
                title: row.get(1)?,
                audio_path: row.get(2)?,
                duration: row.get(3)?,
                transcript: row.get(4)?,
                transcription_status: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;

        Ok(recording)
    }

    pub fn save_recording(&self, recording: Recording) -> Result<i64> {
        if let Some(id) = recording.id {
            self.conn.execute(
                "UPDATE recordings SET title = ?, audio_path = ?, duration = ?, transcript = ?, 
                 transcription_status = ? WHERE id = ?",
                [
                    &recording.title,
                    &recording.audio_path,
                    &recording.duration.to_string(),
                    &recording.transcript.unwrap_or_default(),
                    &recording.transcription_status,
                    &id.to_string(),
                ],
            )?;
            Ok(id)
        } else {
            self.conn.execute(
                "INSERT INTO recordings (title, audio_path, duration, transcript, transcription_status) 
                 VALUES (?, ?, ?, ?, ?)",
                [
                    &recording.title,
                    &recording.audio_path,
                    &recording.duration.to_string(),
                    &recording.transcript.unwrap_or_default(),
                    &recording.transcription_status,
                ],
            )?;
            Ok(self.conn.last_insert_rowid())
        }
    }

    pub fn delete_recording(&self, id: i64) -> Result<()> {
        // First, get the recording to find the audio file path
        let mut stmt = self.conn.prepare("SELECT audio_path FROM recordings WHERE id = ?")?;
        let audio_path: SqliteResult<String> = stmt.query_row([id], |row| row.get(0));

        if let Ok(path) = audio_path {
            // Try to delete the physical file
            if let Err(e) = std::fs::remove_file(&path) {
                eprintln!("Failed to delete audio file {}: {}", path, e);
                // Continue with database deletion even if file deletion fails
            }
        }

        // Delete the database record
        self.conn.execute("DELETE FROM recordings WHERE id = ?", [id])?;
        Ok(())
    }

    pub fn update_transcription(&self, id: i64, transcript: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE recordings SET transcript = ?, transcription_status = 'completed' WHERE id = ?",
            [transcript, &id.to_string()],
        )?;
        Ok(())
    }

    pub fn update_transcription_status(&self, id: i64, transcript: &str, status: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE recordings SET transcript = ?, transcription_status = ? WHERE id = ?",
            [transcript, status, &id.to_string()],
        )?;
        Ok(())
    }

    // Action Items
    pub fn get_all_action_items(&self) -> Result<Vec<ActionItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, meeting_id, content, assignee, due_date, priority, status, created_at 
             FROM action_items ORDER BY created_at DESC"
        )?;

        let items = stmt.query_map([], |row| {
            Ok(ActionItem {
                id: Some(row.get(0)?),
                meeting_id: row.get(1)?,
                content: row.get(2)?,
                assignee: row.get(3)?,
                due_date: row.get(4)?,
                priority: row.get(5)?,
                status: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(items.into_iter().map(|i| i).collect())
    }

    pub fn get_upcoming_action_items(&self, days: i64) -> Result<Vec<ActionItem>> {
        let range = format!("+{} days", days);
        let mut stmt = self.conn.prepare(
            "SELECT id, meeting_id, content, assignee, due_date, priority, status, created_at 
             FROM action_items
             WHERE due_date IS NOT NULL AND due_date != ''
             AND date(due_date) >= date('now')
             AND date(due_date) <= date('now', ?)
             ORDER BY due_date ASC"
        )?;

        let items = stmt.query_map([range], |row| {
            Ok(ActionItem {
                id: Some(row.get(0)?),
                meeting_id: row.get(1)?,
                content: row.get(2)?,
                assignee: row.get(3)?,
                due_date: row.get(4)?,
                priority: row.get(5)?,
                status: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(items.into_iter().map(|i| i).collect())
    }

    pub fn create_action_item(&self, item: ActionItem) -> Result<i64> {
        self.conn.execute(
            "INSERT INTO action_items (meeting_id, content, assignee, due_date, priority, status) 
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            [
                &item.meeting_id.map(|i| i.to_string()).unwrap_or_default(),
                &item.content,
                &item.assignee.unwrap_or_default(),
                &item.due_date.unwrap_or_default(),
                &item.priority,
                &item.status,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn update_action_item(&self, id: i64, updates: serde_json::Value) -> Result<()> {
        if let Some(content) = updates.get("content").and_then(|v| v.as_str()) {
            self.conn.execute(
                "UPDATE action_items SET content = ? WHERE id = ?",
                [content, &id.to_string()],
            )?;
        }
        if let Some(status) = updates.get("status").and_then(|v| v.as_str()) {
            self.conn.execute(
                "UPDATE action_items SET status = ? WHERE id = ?",
                [status, &id.to_string()],
            )?;
        }
        Ok(())
    }

    pub fn delete_action_item(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM action_items WHERE id = ?", [id])?;
        Ok(())
    }

    // Settings
    pub fn get_settings(&self) -> Result<serde_json::Value> {
        let mut stmt = self.conn.prepare("SELECT key, value FROM settings")?;
        
        let mut settings = serde_json::Map::new();
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?
            ))
        })?;

        for row in rows {
            let (key, value) = row?;
            settings.insert(key, serde_json::json!(value));
        }

        // Default settings
        if !settings.contains_key("asr_service_url") {
            settings.insert("asr_service_url".into(), serde_json::json!("http://localhost:8000/asr"));
        }
        if !settings.contains_key("llm_service_url") {
            settings.insert("llm_service_url".into(), serde_json::json!("http://localhost:8080/v1/chat/completions"));
        }
        if !settings.contains_key("llm_model") {
            settings.insert("llm_model".into(), serde_json::json!(""));
        }
        if !settings.contains_key("llm_api_key") {
            settings.insert("llm_api_key".into(), serde_json::json!(""));
        }

        Ok(serde_json::Value::Object(settings))
    }

    pub fn update_settings(&self, settings: serde_json::Value) -> Result<()> {
        if let Some(obj) = settings.as_object() {
            for (key, value) in obj {
                if let Some(str_value) = value.as_str() {
                    self.conn.execute(
                        "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                        [key, str_value],
                    )?;
                }
            }
        }
        Ok(())
    }

    // Tags
    pub fn get_all_tags(&self) -> Result<Vec<crate::models::Tag>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, color FROM tags ORDER BY name"
        )?;

        let tags = stmt.query_map([], |row| {
            Ok(crate::models::Tag {
                id: Some(row.get(0)?),
                name: row.get(1)?,
                color: row.get(2)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(tags)
    }

    pub fn create_tag(&self, tag: crate::models::Tag) -> Result<i64> {
        self.conn.execute(
            "INSERT INTO tags (name, color) VALUES (?1, ?2)",
            [&tag.name, &tag.color],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn update_tag(&self, id: i64, tag: crate::models::Tag) -> Result<()> {
        self.conn.execute(
            "UPDATE tags SET name = ?, color = ? WHERE id = ?",
            [&tag.name, &tag.color, &id.to_string()],
        )?;
        Ok(())
    }

    pub fn delete_tag(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM tags WHERE id = ?", [id])?;
        Ok(())
    }

    // Templates
    pub fn get_all_templates(&self) -> Result<Vec<crate::models::Template>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, description, icon, default_tags, default_todos FROM templates ORDER BY name"
        )?;

        let templates = stmt.query_map([], |row| {
            Ok(crate::models::Template {
                id: Some(row.get(0)?),
                name: row.get(1)?,
                description: row.get(2)?,
                icon: row.get(3)?,
                default_tags: serde_json::from_str(row.get::<_, String>(4)?.as_str())
                    .unwrap_or_default(),
                default_todos: serde_json::from_str(row.get::<_, String>(5)?.as_str())
                    .unwrap_or_default(),
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(templates)
    }

    pub fn create_template(&self, template: crate::models::Template) -> Result<i64> {
        let tags_json = serde_json::to_string(&template.default_tags)?;
        let todos_json = serde_json::to_string(&template.default_todos)?;

        self.conn.execute(
            "INSERT INTO templates (name, description, icon, default_tags, default_todos)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            [
                &template.name,
                &template.description.unwrap_or_default(),
                &template.icon.unwrap_or_default(),
                &tags_json,
                &todos_json,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn update_template(&self, id: i64, template: crate::models::Template) -> Result<()> {
        let tags_json = serde_json::to_string(&template.default_tags)?;
        let todos_json = serde_json::to_string(&template.default_todos)?;

        self.conn.execute(
            "UPDATE templates SET name = ?, description = ?, icon = ?, default_tags = ?, default_todos = ? WHERE id = ?",
            [
                &template.name,
                &template.description.unwrap_or_default(),
                &template.icon.unwrap_or_default(),
                &tags_json,
                &todos_json,
                &id.to_string(),
            ],
        )?;
        Ok(())
    }

    pub fn delete_template(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM templates WHERE id = ?", [id])?;
        Ok(())
    }

    pub fn create_meeting_from_template(&self, template_id: i64) -> Result<i64> {
        let mut stmt = self.conn.prepare(
            "SELECT name, default_tags, default_todos FROM templates WHERE id = ?"
        )?;

        let template = stmt.query_row([template_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;

        let tags: Vec<String> = serde_json::from_str(template.1.as_str()).unwrap_or_default();
        let todos: Vec<String> = serde_json::from_str(template.2.as_str()).unwrap_or_default();
        let tags_json = serde_json::to_string(&tags)?;

        self.conn.execute(
            "INSERT INTO meetings (title, transcript, summary, segments_summary, keypoints, tags) 
             VALUES (?1, '', '', '', '', ?2)",
            [&template.0, &tags_json],
        )?;
        let meeting_id = self.conn.last_insert_rowid();

        for todo in todos {
            if todo.trim().is_empty() {
                continue;
            }
            self.conn.execute(
                "INSERT INTO action_items (meeting_id, content, priority, status) VALUES (?1, ?2, 'medium', 'pending')",
                [&meeting_id.to_string(), &todo],
            )?;
        }

        Ok(meeting_id)
    }
}
