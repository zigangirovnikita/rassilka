use crate::models::{Account, Campaign, EventLog, Message, QueueTask, WorkerState};
use crate::storage::{clean_display_time, db, now_string};
use rusqlite::{params, Connection, OptionalExtension};
use tauri::AppHandle;

pub fn count_status(connection: &Connection, status: &str) -> Result<i64, String> {
    connection
        .query_row(
            "SELECT COUNT(*) FROM messages WHERE status = ?",
            [status],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

pub fn count_sent_today(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row(
            "
            SELECT COUNT(*) FROM messages
            WHERE status = 'success'
              AND date(CAST(sent_at AS INTEGER), 'unixepoch', 'localtime') = date('now', 'localtime')
            ",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

pub fn load_account(connection: &Connection) -> Option<Account> {
    connection
        .query_row(
            "SELECT username, profile_dir, connected FROM accounts WHERE id = 1",
            [],
            |row| {
                Ok(Account {
                    username: row.get(0)?,
                    profile_dir: row.get(1)?,
                    connected: row.get::<_, i64>(2)? == 1,
                })
            },
        )
        .ok()
}

pub fn load_campaign(connection: &Connection) -> Result<Campaign, String> {
    connection
        .query_row(
            "
            SELECT name, daily_limit, min_interval_minutes, max_interval_minutes,
                   schedule_start, schedule_end, last_run_at
            FROM campaigns WHERE id = 1
            ",
            [],
            |row| {
                Ok(Campaign {
                    name: row.get(0)?,
                    daily_limit: row.get(1)?,
                    min_interval_minutes: row.get(2)?,
                    max_interval_minutes: row.get(3)?,
                    schedule_start: row.get(4)?,
                    schedule_end: row.get(5)?,
                    last_run_at: clean_display_time(row.get(6)?),
                })
            },
        )
        .map_err(|error| error.to_string())
}

pub fn load_messages(connection: &Connection, limit: i64) -> Result<Vec<Message>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, instagram_username, profile_url, message_text, status,
                   created_at, sent_at, error, next_run_at
            FROM messages
            ORDER BY id DESC
            LIMIT ?
            ",
        )
        .map_err(|error| error.to_string())?;
    let result = statement
        .query_map([limit], row_to_message)
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string());
    result
}

pub fn load_next_message(connection: &Connection) -> Result<Option<Message>, String> {
    connection
        .query_row(
            "
            SELECT id, instagram_username, profile_url, message_text, status,
                   created_at, sent_at, error, next_run_at
            FROM messages
            WHERE status = 'waiting'
            ORDER BY id ASC
            LIMIT 1
            ",
            [],
            row_to_message,
        )
        .optional()
        .map_err(|error| error.to_string())
}

pub fn load_next_task(connection: &Connection) -> Result<Option<QueueTask>, String> {
    connection
        .query_row(
            "
            SELECT id, instagram_username, profile_url, message_text
            FROM messages
            WHERE status = 'waiting'
            ORDER BY id ASC
            LIMIT 1
            ",
            [],
            |row| {
                Ok(QueueTask {
                    id: row.get(0)?,
                    instagram_username: row.get(1)?,
                    profile_url: row.get(2)?,
                    message_text: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())
}

pub fn load_events(connection: &Connection) -> Result<Vec<EventLog>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, level, message, message_id, created_at
            FROM event_logs
            ORDER BY id DESC
            LIMIT 100
            ",
        )
        .map_err(|error| error.to_string())?;
    let result = statement
        .query_map([], |row| {
            Ok(EventLog {
                id: row.get(0)?,
                level: row.get(1)?,
                message: row.get(2)?,
                message_id: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string());
    result
}

pub fn load_worker_state(connection: &Connection) -> Result<WorkerState, String> {
    connection
        .query_row(
            "
            SELECT status, step, current_message_id, next_run_at
            FROM worker_state
            WHERE id = 1
            ",
            [],
            |row| {
                let status: String = row.get(0)?;
                Ok(WorkerState {
                    can_start: matches!(status.as_str(), "idle" | "error" | "paused"),
                    can_pause: matches!(status.as_str(), "running" | "waiting"),
                    can_stop: matches!(status.as_str(), "running" | "waiting" | "paused"),
                    status,
                    step: row.get(1)?,
                    current_message_id: row.get(2)?,
                    next_run_at: row.get(3)?,
                })
            },
        )
        .map_err(|error| error.to_string())
}

pub fn set_worker_state(
    connection: &Connection,
    status: &str,
    step: &str,
    current_message_id: Option<i64>,
    next_run_at: Option<&str>,
) -> Result<(), String> {
    connection
        .execute(
            "
            INSERT INTO worker_state (id, status, step, current_message_id, next_run_at, updated_at)
            VALUES (1, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              status = excluded.status,
              step = excluded.step,
              current_message_id = excluded.current_message_id,
              next_run_at = excluded.next_run_at,
              updated_at = excluded.updated_at
            ",
            params![status, step, current_message_id, next_run_at, now_string()],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn log_event(
    connection: &Connection,
    level: &str,
    message: &str,
    message_id: Option<i64>,
) -> Result<(), String> {
    connection
        .execute(
            "
            INSERT INTO event_logs (level, message, message_id, created_at)
            VALUES (?, ?, ?, ?)
            ",
            params![level, message, message_id, now_string()],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn update_message_status(
    app: &AppHandle,
    id: i64,
    status: &str,
    error: Option<&str>,
) -> Result<(), String> {
    let connection = db(app)?;
    connection
        .execute(
            "
            UPDATE messages
            SET status = ?, error = ?, next_run_at = NULL
            WHERE id = ?
            ",
            params![status, error, id],
        )
        .map_err(|error| error.to_string())?;
    log_event(
        &connection,
        "info",
        &format!("Сообщение #{}: {}", id, status),
        Some(id),
    )
}

fn row_to_message(row: &rusqlite::Row) -> rusqlite::Result<Message> {
    Ok(Message {
        id: row.get(0)?,
        instagram_username: row.get(1)?,
        profile_url: row.get(2)?,
        message_text: row.get(3)?,
        status: row.get(4)?,
        created_at: row.get(5)?,
        sent_at: row.get(6)?,
        error: row.get(7)?,
        next_run_at: row.get(8)?,
    })
}
