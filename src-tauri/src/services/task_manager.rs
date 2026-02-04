use crate::models::{Task, TaskStatus, TaskType};
use rusqlite::{Connection, Result as SqliteResult};

pub struct TaskManager {
    conn: Connection,
}

impl TaskManager {
    pub fn new() -> SqliteResult<Self> {
        let conn = Connection::open("meeting_assistant.db")?;
        Ok(Self { conn })
    }

    pub fn create_task(
        &self,
        task_type: TaskType,
        data: serde_json::Value,
    ) -> SqliteResult<i64> {
        self.conn.execute(
            "INSERT INTO tasks (task_type, status, progress, data, created_at, updated_at) 
             VALUES (?1, ?2, 0, ?3, datetime('now'), datetime('now'))",
            [
                &serde_json::to_string(&task_type).unwrap(),
                &serde_json::to_string(&TaskStatus::Pending).unwrap(),
                &serde_json::to_string(&data).unwrap(),
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn update_progress(&self, task_id: i64, progress: i32) -> SqliteResult<()> {
        self.conn.execute(
            "UPDATE tasks SET progress = ?1, updated_at = datetime('now') WHERE id = ?2",
            [progress, task_id.try_into().unwrap()],
        )?;
        Ok(())
    }

    pub fn update_status(&self, task_id: i64, status: TaskStatus) -> SqliteResult<()> {
        self.conn.execute(
            "UPDATE tasks SET status = ?1, updated_at = datetime('now') WHERE id = ?2",
            [&serde_json::to_string(&status).unwrap(), &task_id.to_string()],
        )?;
        Ok(())
    }

    pub fn restore_tasks(&self) -> SqliteResult<Vec<Task>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_type, status, progress, data, error_message, created_at, updated_at 
             FROM tasks WHERE status != 'completed'"
        )?;

        let tasks = stmt.query_map([], |row| {
            Ok(Task {
                id: Some(row.get(0)?),
                task_type: serde_json::from_str(row.get::<_, String>(1)?.as_str()).unwrap(),
                status: serde_json::from_str(row.get::<_, String>(2)?.as_str()).unwrap(),
                progress: row.get(3)?,
                data: serde_json::from_str(row.get::<_, String>(4)?.as_str()).unwrap(),
                error_message: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?.collect::<SqliteResult<Vec<_>>>()?;

        Ok(tasks)
    }

    pub fn mark_completed(&self, task_id: i64) -> SqliteResult<()> {
        self.update_status(task_id, TaskStatus::Completed)?;
        self.update_progress(task_id, 100)?;
        Ok(())
    }

    pub fn mark_failed(&self, task_id: i64, error: String) -> SqliteResult<()> {
        self.conn.execute(
            "UPDATE tasks SET status = ?1, error_message = ?2, updated_at = datetime('now') WHERE id = ?3",
            [
                &serde_json::to_string(&TaskStatus::Failed).unwrap(),
                &error,
                &task_id.to_string(),
            ],
        )?;
        Ok(())
    }
}
