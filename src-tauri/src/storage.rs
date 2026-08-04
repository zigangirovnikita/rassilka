use rusqlite::Connection;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub fn now_string() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs() as i64)
        .unwrap_or(0)
}

pub fn display_time() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = Command::new("date").args(["+%H:%M"]).output() {
            return String::from_utf8_lossy(&output.stdout).trim().to_string();
        }
    }
    now_string()
}

pub fn clean_display_time(value: Option<String>) -> Option<String> {
    value.filter(|item| {
        item.len() == 5
            && item.as_bytes().get(2) == Some(&b':')
            && item
                .chars()
                .enumerate()
                .all(|(index, char)| index == 2 || char.is_ascii_digit())
    })
}

pub fn app_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let storage = app_root(app)?.join("storage");
    fs::create_dir_all(&storage).map_err(|error| error.to_string())?;
    Ok(storage.join("agent.sqlite"))
}

pub fn db(app: &AppHandle) -> Result<Connection, String> {
    let connection = Connection::open(db_path(app)?).map_err(|error| error.to_string())?;
    connection
        .execute_batch(
            "
            PRAGMA journal_mode = WAL;

            CREATE TABLE IF NOT EXISTS accounts (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              username TEXT,
              profile_dir TEXT NOT NULL,
              connected INTEGER NOT NULL DEFAULT 0,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS campaigns (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              name TEXT NOT NULL,
              daily_limit INTEGER NOT NULL,
              min_interval_minutes INTEGER NOT NULL,
              max_interval_minutes INTEGER NOT NULL,
              schedule_start TEXT NOT NULL,
              schedule_end TEXT NOT NULL,
              last_run_at TEXT
            );

            CREATE TABLE IF NOT EXISTS messages (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              instagram_username TEXT NOT NULL,
              profile_url TEXT NOT NULL,
              message_text TEXT NOT NULL,
              status TEXT NOT NULL CHECK(status IN ('waiting','processing','success','failed')),
              created_at TEXT NOT NULL,
              sent_at TEXT,
              error TEXT
            );

            CREATE TABLE IF NOT EXISTS event_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              level TEXT NOT NULL,
              message TEXT NOT NULL,
              message_id INTEGER,
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS worker_state (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              status TEXT NOT NULL,
              step TEXT NOT NULL,
              current_message_id INTEGER,
              next_run_at TEXT,
              updated_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| error.to_string())?;

    migrate_messages_table(&connection)?;

    let _ = connection.execute("ALTER TABLE messages ADD COLUMN next_run_at TEXT", []);
    connection
        .execute(
            "
            INSERT OR IGNORE INTO worker_state
              (id, status, step, updated_at)
            VALUES
              (1, 'idle', 'Ожидает запуска', ?)
            ",
            [now_string()],
        )
        .map_err(|error| error.to_string())?;

    connection
        .execute(
            "
            INSERT OR IGNORE INTO campaigns
              (id, name, daily_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end)
            VALUES
              (1, 'Первая рассылка', 100, 15, 40, '09:00', '21:00')
            ",
            [],
        )
        .map_err(|error| error.to_string())?;

    Ok(connection)
}

fn migrate_messages_table(connection: &Connection) -> Result<(), String> {
    let version: i64 = connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap_or(0);
    if version >= 2 {
        return Ok(());
    }

    connection
        .execute_batch(
            "
            CREATE TABLE IF NOT EXISTS messages_v2 (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              instagram_username TEXT NOT NULL,
              profile_url TEXT NOT NULL,
              message_text TEXT NOT NULL,
              status TEXT NOT NULL CHECK(status IN ('waiting','scheduled','processing','success','failed','skipped','cancelled')),
              created_at TEXT NOT NULL,
              sent_at TEXT,
              error TEXT,
              next_run_at TEXT
            );

            INSERT OR IGNORE INTO messages_v2
              (id, instagram_username, profile_url, message_text, status, created_at, sent_at, error, next_run_at)
            SELECT id, instagram_username, profile_url, message_text, status, created_at, sent_at, error, NULL
            FROM messages;

            DROP TABLE messages;
            ALTER TABLE messages_v2 RENAME TO messages;
            PRAGMA user_version = 2;
            ",
        )
        .map_err(|error| error.to_string())
}
