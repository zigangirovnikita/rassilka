export function migrateProductTables(db) {
  migrateCampaignLimits(db);
  migrateFirstMessageTemplates(db);
  migrateMailingSettings(db);
  migrateMailingRecipientReview(db);
  recoverInterruptedMailings(db);
}

function migrateCampaignLimits(db) {
  addColumn(db, 'campaigns', 'hourly_limit', 'INTEGER NOT NULL DEFAULT 20');
  db.exec(`
    UPDATE campaigns
    SET
      hourly_limit = CASE WHEN hourly_limit < 1 OR hourly_limit > 20 THEN 20 ELSE hourly_limit END,
      daily_limit = CASE WHEN daily_limit < 1 THEN 1 WHEN daily_limit > 100 THEN 100 ELSE daily_limit END,
      min_interval_minutes = CASE
        WHEN min_interval_minutes = 15 AND max_interval_minutes = 40 THEN 1
        WHEN min_interval_minutes < 1 THEN 1
        WHEN min_interval_minutes > 10 THEN 10
        ELSE min_interval_minutes
      END,
      max_interval_minutes = CASE
        WHEN min_interval_minutes = 15 AND max_interval_minutes = 40 THEN 10
        WHEN max_interval_minutes < 1 THEN 1
        WHEN max_interval_minutes > 10 THEN 10
        ELSE max_interval_minutes
      END,
      schedule_start = '08:00',
      schedule_end = '22:00'
  `);
}

function migrateFirstMessageTemplates(db) {
  const table = tableSql(db, 'first_message_templates');
  const columns = columnNames(db, 'first_message_templates');
  const hasCompositeUnique = /UNIQUE\s*\(\s*workspace_id\s*,\s*instagram_profile_id\s*,\s*template_id\s*\)/i.test(table);
  if (hasCompositeUnique && columns.has('postgres_sync_status')) return;

  db.exec(`
    DROP TABLE IF EXISTS first_message_templates_v3;
    CREATE TABLE first_message_templates_v3 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      instagram_profile_id TEXT NOT NULL,
      template_id TEXT NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','draft','archived','deleted')),
      sent_count INTEGER NOT NULL DEFAULT 0,
      postgres_sync_status TEXT NOT NULL DEFAULT 'pending',
      postgres_sync_error TEXT,
      postgres_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(workspace_id, instagram_profile_id, template_id)
    );
    INSERT OR IGNORE INTO first_message_templates_v3
      (id, workspace_id, instagram_profile_id, template_id, name, text, status,
       sent_count, postgres_sync_status, created_at, updated_at)
    SELECT id, workspace_id, instagram_profile_id, template_id, name, text, status,
      sent_count, 'pending', created_at, updated_at
    FROM first_message_templates;
    DROP TABLE first_message_templates;
    ALTER TABLE first_message_templates_v3 RENAME TO first_message_templates;
    CREATE INDEX IF NOT EXISTS idx_first_messages_profile
      ON first_message_templates(workspace_id, instagram_profile_id, status, updated_at DESC);
  `);
}

function migrateMailingSettings(db) {
  addColumn(db, 'mailings', 'hourly_limit', 'INTEGER NOT NULL DEFAULT 20');
  addColumn(db, 'mailings', 'min_interval_minutes', 'INTEGER NOT NULL DEFAULT 1');
  addColumn(db, 'mailings', 'max_interval_minutes', 'INTEGER NOT NULL DEFAULT 10');
  db.exec("UPDATE mailings SET schedule_start = '08:00', schedule_end = '22:00'");
}

function migrateMailingRecipientReview(db) {
  addColumn(db, 'mailing_recipients', 'review_status', "TEXT NOT NULL DEFAULT 'pending'");
  addColumn(db, 'mailing_recipients', 'edited_message_text', 'TEXT');
  addColumn(db, 'mailing_recipients', 'send_status', "TEXT NOT NULL DEFAULT 'not_ready'");
  addColumn(db, 'mailing_recipients', 'next_attempt_at', 'TEXT');
  addColumn(db, 'mailing_recipients', 'last_attempt_at', 'TEXT');
  addColumn(db, 'mailing_recipients', 'sending_started_at', 'TEXT');
  db.exec(`
    UPDATE mailing_recipients
    SET send_status = CASE
      WHEN status = 'sent' THEN 'sent'
      WHEN status = 'ready_to_send' AND review_status = 'approved' THEN 'approved'
      WHEN status = 'ready_to_send' THEN 'pending_review'
      WHEN status = 'failed' THEN 'failed'
      ELSE send_status
    END
  `);
}

function recoverInterruptedMailings(db) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE mailing_recipients
    SET status = 'queued', generation_status = 'queued',
        error = 'Проверка была прервана перезапуском приложения', updated_at = ?
    WHERE status = 'checking'
  `).run(now);
  db.prepare(`
    UPDATE mailing_recipients
    SET send_status = 'failed', error = 'Отправка была прервана перезапуском приложения',
        updated_at = ?
    WHERE send_status = 'sending'
  `).run(now);
  db.prepare(`
    UPDATE mailings
    SET status = 'queued', last_error = 'Работа была прервана перезапуском приложения', updated_at = ?
    WHERE status = 'running'
  `).run(now);
}

function addColumn(db, tableName, columnName, definition) {
  if (columnNames(db, tableName).has(columnName)) return;
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
}

function columnNames(db, tableName) {
  return new Set(db.prepare(`PRAGMA table_info(${tableName})`).all().map(column => column.name));
}

function tableSql(db, tableName) {
  return db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName)?.sql || '';
}
