import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function initDatabase(filePath) {
  mkdirSync(dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec(`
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
  `);
  migrateMessagesTable(db);
  db.prepare(`
    INSERT OR IGNORE INTO worker_state (id, status, step, updated_at)
    VALUES (1, 'idle', 'Ожидает запуска', ?)
  `).run(new Date().toISOString());
  return db;
}

function migrateMessagesTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'messages'").get();
  if (table?.sql?.includes("'scheduled'") && table.sql.includes("'skipped'") && table.sql.includes('next_run_at')) {
    db.exec('PRAGMA user_version = 2');
    return;
  }

  db.exec(`
    DROP TABLE IF EXISTS messages_v2;

    CREATE TABLE messages_v2 (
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
    SELECT id, instagram_username, profile_url, message_text,
      CASE
        WHEN status IN ('waiting','scheduled','processing','success','failed','skipped','cancelled') THEN status
        ELSE 'failed'
      END,
      created_at, sent_at, error, NULL
    FROM messages;

    DROP TABLE messages;
    ALTER TABLE messages_v2 RENAME TO messages;
    PRAGMA user_version = 2;
  `);
}
