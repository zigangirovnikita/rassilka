import { mkdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrateProductTables } from './productMigrations.js';

export function initDatabase(filePath) {
  mkdirSync(dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      username TEXT,
      profile_dir TEXT NOT NULL,
      connected INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_identity (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      workspace_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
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
      instagram_profile_id TEXT NOT NULL DEFAULT '',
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
      instagram_profile_id TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      message_id INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worker_state (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      step TEXT NOT NULL,
      current_message_id INTEGER,
      next_run_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integration_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      meta_app_id TEXT NOT NULL DEFAULT '',
      meta_app_secret TEXT NOT NULL DEFAULT '',
      instagram_account_id TEXT NOT NULL DEFAULT '',
      meta_access_token TEXT NOT NULL DEFAULT '',
      meta_verify_token TEXT NOT NULL DEFAULT '',
      meta_callback_url TEXT NOT NULL DEFAULT '',
      meta_status TEXT NOT NULL DEFAULT 'not_configured',
      apify_api_token TEXT NOT NULL DEFAULT '',
      apify_status TEXT NOT NULL DEFAULT 'not_configured',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profile_probe_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      profile_url TEXT NOT NULL,
      webhook_url TEXT NOT NULL,
      status TEXT NOT NULL,
      profile_json TEXT,
      n8n_status INTEGER,
      n8n_response TEXT,
      screenshot_bytes INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS first_message_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      instagram_profile_id TEXT NOT NULL,
      template_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','draft','archived','deleted')),
      sent_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mailings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      instagram_profile_id TEXT NOT NULL,
      mailing_id TEXT NOT NULL UNIQUE,
      base_id TEXT NOT NULL,
      base_name TEXT NOT NULL,
      first_message_template_id TEXT NOT NULL,
      first_message_name TEXT NOT NULL,
      first_message_text TEXT NOT NULL,
      send_mode TEXT NOT NULL CHECK(send_mode IN ('new','all')),
      uniqueness TEXT NOT NULL CHECK(uniqueness IN ('partial','full')),
      daily_limit INTEGER NOT NULL,
      schedule_start TEXT NOT NULL,
      schedule_end TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('queued','running','paused','completed','failed','stopped')),
      total_count INTEGER NOT NULL DEFAULT 0,
      checked_count INTEGER NOT NULL DEFAULT 0,
      ready_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      sent_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS mailing_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      instagram_profile_id TEXT NOT NULL,
      mailing_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL UNIQUE,
      base_id TEXT NOT NULL,
      username TEXT NOT NULL,
      profile_url TEXT NOT NULL,
      comment_text TEXT,
      raw_json TEXT,
      status TEXT NOT NULL CHECK(status IN ('queued','checking','ready_to_send','skipped','failed','sent')),
      attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      screenshot_bytes INTEGER NOT NULL DEFAULT 0,
      profile_json TEXT,
      prepared_payload_json TEXT,
      generated_message_text TEXT,
      generation_status TEXT,
      generation_error TEXT,
      n8n_response_json TEXT,
      postgres_sync_status TEXT,
      postgres_sync_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      checked_at TEXT,
      generated_at TEXT,
      sent_at TEXT,
      UNIQUE(mailing_id, username)
    );
  `);
  ensureAppIdentity(db);
  migrateAccountsTable(db);
  migrateCampaignsTable(db);
  migrateMessagesTable(db);
  migrateEventLogsTable(db);
  migrateWorkerStateTable(db);
  migrateIntegrationSettingsTable(db);
  migrateFirstMessageTemplatesTable(db);
  migrateMailingsTables(db);
  migrateMailingRecipientsGeneratedColumns(db);
  migrateProductTables(db);
  return db;
}

function ensureAppIdentity(db) {
  db.prepare(`
    INSERT OR IGNORE INTO app_identity (id, workspace_id, created_at)
    VALUES (1, ?, ?)
  `).run(`wsp_${randomUUID()}`, new Date().toISOString());
}

function migrateAccountsTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").get();
  const columns = db.prepare('PRAGMA table_info(accounts)').all();
  if (!columns.some(column => column.name === 'instagram_profile_id')) {
    db.exec("ALTER TABLE accounts ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
  }
  if (table?.sql?.includes('CHECK (id = 1)')) {
    db.exec(`
      DROP TABLE IF EXISTS accounts_v2;
      CREATE TABLE accounts_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instagram_profile_id TEXT NOT NULL UNIQUE,
        username TEXT,
        profile_dir TEXT NOT NULL,
        connected INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO accounts_v2
        (id, instagram_profile_id, username, profile_dir, connected, updated_at)
      SELECT id, instagram_profile_id, username, profile_dir, connected, updated_at
      FROM accounts;
      DROP TABLE accounts;
      ALTER TABLE accounts_v2 RENAME TO accounts;
    `);
  }
  const rows = db.prepare('SELECT id, username, profile_dir AS profileDir, instagram_profile_id AS instagramProfileId FROM accounts').all();
  const update = db.prepare('UPDATE accounts SET instagram_profile_id = ? WHERE id = ?');
  for (const row of rows) {
    if (row.instagramProfileId) continue;
    const seed = row.username || row.profileDir || `account:${row.id}`;
    update.run(`igp_${createHash('sha256').update(seed).digest('hex').slice(0, 16)}`, row.id);
  }
}

function migrateCampaignsTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'campaigns'").get();
  const columns = db.prepare('PRAGMA table_info(campaigns)').all();
  if (!columns.some(column => column.name === 'instagram_profile_id')) {
    db.exec("ALTER TABLE campaigns ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
  }
  if (!table?.sql?.includes('CHECK (id = 1)') && table?.sql?.includes('instagram_profile_id TEXT NOT NULL UNIQUE')) return;
  db.exec(`
    DROP TABLE IF EXISTS campaigns_v2;
    CREATE TABLE campaigns_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      daily_limit INTEGER NOT NULL,
      min_interval_minutes INTEGER NOT NULL,
      max_interval_minutes INTEGER NOT NULL,
      schedule_start TEXT NOT NULL,
      schedule_end TEXT NOT NULL,
      last_run_at TEXT
    );
    INSERT OR IGNORE INTO campaigns_v2
      (instagram_profile_id, name, daily_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end, last_run_at)
    SELECT COALESCE(NULLIF(campaigns.instagram_profile_id, ''), first_profile.instagram_profile_id, 'igp_local_default'),
      campaigns.name, campaigns.daily_limit, campaigns.min_interval_minutes, campaigns.max_interval_minutes,
      campaigns.schedule_start, campaigns.schedule_end, campaigns.last_run_at
    FROM campaigns
    LEFT JOIN (SELECT instagram_profile_id FROM accounts ORDER BY id LIMIT 1) AS first_profile;
    DROP TABLE campaigns;
    ALTER TABLE campaigns_v2 RENAME TO campaigns;
  `);
}

function migrateMessagesTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'messages'").get();
  const columns = db.prepare('PRAGMA table_info(messages)').all();
  if (!columns.some(column => column.name === 'instagram_profile_id')) {
    db.exec("ALTER TABLE messages ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
  }
  if (table?.sql?.includes("'scheduled'") && table.sql.includes("'skipped'") && table.sql.includes('next_run_at') && table.sql.includes('instagram_profile_id')) {
    db.exec('PRAGMA user_version = 2');
    return;
  }

  db.exec(`
    DROP TABLE IF EXISTS messages_v2;

    CREATE TABLE messages_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL DEFAULT '',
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
      (id, instagram_profile_id, instagram_username, profile_url, message_text, status, created_at, sent_at, error, next_run_at)
    SELECT id, COALESCE(NULLIF(messages.instagram_profile_id, ''), first_profile.instagram_profile_id, 'igp_local_default'),
      instagram_username, profile_url, message_text,
      CASE
        WHEN status IN ('waiting','scheduled','processing','success','failed','skipped','cancelled') THEN status
        ELSE 'failed'
      END,
      created_at, sent_at, error, NULL
    FROM messages
    LEFT JOIN (SELECT instagram_profile_id FROM accounts ORDER BY id LIMIT 1) AS first_profile;

    DROP TABLE messages;
    ALTER TABLE messages_v2 RENAME TO messages;
    PRAGMA user_version = 2;
  `);
}

function migrateEventLogsTable(db) {
  const columns = db.prepare('PRAGMA table_info(event_logs)').all();
  if (columns.some(column => column.name === 'instagram_profile_id')) return;
  db.exec("ALTER TABLE event_logs ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
}

function migrateWorkerStateTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'worker_state'").get();
  const columns = db.prepare('PRAGMA table_info(worker_state)').all();
  if (!columns.some(column => column.name === 'instagram_profile_id')) {
    db.exec("ALTER TABLE worker_state ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
  }
  if (!table?.sql?.includes('CHECK (id = 1)') && table?.sql?.includes('instagram_profile_id TEXT NOT NULL UNIQUE')) return;
  db.exec(`
    DROP TABLE IF EXISTS worker_state_v2;
    CREATE TABLE worker_state_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      step TEXT NOT NULL,
      current_message_id INTEGER,
      next_run_at TEXT,
      updated_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO worker_state_v2
      (instagram_profile_id, status, step, current_message_id, next_run_at, updated_at)
    SELECT COALESCE(NULLIF(worker_state.instagram_profile_id, ''), first_profile.instagram_profile_id, 'igp_local_default'),
      worker_state.status, worker_state.step, worker_state.current_message_id, worker_state.next_run_at, worker_state.updated_at
    FROM worker_state
    LEFT JOIN (SELECT instagram_profile_id FROM accounts ORDER BY id LIMIT 1) AS first_profile;
    DROP TABLE worker_state;
    ALTER TABLE worker_state_v2 RENAME TO worker_state;
  `);
}

function migrateIntegrationSettingsTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'integration_settings'").get();
  const columns = db.prepare('PRAGMA table_info(integration_settings)').all();
  if (!columns.some(column => column.name === 'instagram_profile_id')) {
    db.exec("ALTER TABLE integration_settings ADD COLUMN instagram_profile_id TEXT NOT NULL DEFAULT ''");
  }
  if (!table?.sql?.includes('CHECK (id = 1)') && table?.sql?.includes('instagram_profile_id TEXT NOT NULL UNIQUE')) return;
  db.exec(`
    DROP TABLE IF EXISTS integration_settings_v2;
    CREATE TABLE integration_settings_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instagram_profile_id TEXT NOT NULL UNIQUE,
      meta_app_id TEXT NOT NULL DEFAULT '',
      meta_app_secret TEXT NOT NULL DEFAULT '',
      instagram_account_id TEXT NOT NULL DEFAULT '',
      meta_access_token TEXT NOT NULL DEFAULT '',
      meta_verify_token TEXT NOT NULL DEFAULT '',
      meta_callback_url TEXT NOT NULL DEFAULT '',
      meta_status TEXT NOT NULL DEFAULT 'not_configured',
      apify_api_token TEXT NOT NULL DEFAULT '',
      apify_status TEXT NOT NULL DEFAULT 'not_configured',
      updated_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO integration_settings_v2
      (instagram_profile_id, meta_app_id, meta_app_secret, instagram_account_id, meta_access_token,
       meta_verify_token, meta_callback_url, meta_status, apify_api_token, apify_status, updated_at)
    SELECT COALESCE(NULLIF(integration_settings.instagram_profile_id, ''), first_profile.instagram_profile_id, 'igp_local_default'),
      integration_settings.meta_app_id, integration_settings.meta_app_secret, integration_settings.instagram_account_id,
      integration_settings.meta_access_token, integration_settings.meta_verify_token, integration_settings.meta_callback_url,
      integration_settings.meta_status, integration_settings.apify_api_token, integration_settings.apify_status,
      integration_settings.updated_at
    FROM integration_settings
    LEFT JOIN (SELECT instagram_profile_id FROM accounts ORDER BY id LIMIT 1) AS first_profile;
    DROP TABLE integration_settings;
    ALTER TABLE integration_settings_v2 RENAME TO integration_settings;
  `);
}

function migrateFirstMessageTemplatesTable(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'first_message_templates'").get();
  if (!table?.sql || table.sql.includes("'deleted'")) return;
  db.exec(`
    DROP TABLE IF EXISTS first_message_templates_v2;
    CREATE TABLE first_message_templates_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      instagram_profile_id TEXT NOT NULL,
      template_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','draft','archived','deleted')),
      sent_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO first_message_templates_v2
      (id, workspace_id, instagram_profile_id, template_id, name, text, status, sent_count, created_at, updated_at)
    SELECT id, workspace_id, instagram_profile_id, template_id, name, text,
      CASE WHEN status IN ('active','draft','archived','deleted') THEN status ELSE 'draft' END,
      sent_count, created_at, updated_at
    FROM first_message_templates;
    DROP TABLE first_message_templates;
    ALTER TABLE first_message_templates_v2 RENAME TO first_message_templates;
  `);
}

function migrateMailingsTables(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_mailings_profile
      ON mailings(workspace_id, instagram_profile_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_mailing_recipients_mailing
      ON mailing_recipients(mailing_id, status, id);
    CREATE INDEX IF NOT EXISTS idx_mailing_recipients_profile_base_user
      ON mailing_recipients(workspace_id, instagram_profile_id, base_id, username);
  `);
}

function migrateMailingRecipientsGeneratedColumns(db) {
  const columns = db.prepare('PRAGMA table_info(mailing_recipients)').all();
  const existing = new Set(columns.map(column => column.name));
  const additions = [
    ['generated_message_text', 'TEXT'],
    ['generation_status', 'TEXT'],
    ['generation_error', 'TEXT'],
    ['n8n_response_json', 'TEXT'],
    ['postgres_sync_status', 'TEXT'],
    ['postgres_sync_error', 'TEXT'],
    ['generated_at', 'TEXT']
  ];
  for (const [name, type] of additions) {
    if (!existing.has(name)) db.exec(`ALTER TABLE mailing_recipients ADD COLUMN ${name} ${type}`);
  }
}
