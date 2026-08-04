export function nowIso() {
  return new Date().toISOString();
}

export function workerState(status = 'idle', step = 'Ожидает запуска') {
  return {
    status,
    step,
    currentMessageId: null,
    nextRunAt: null,
    canStart: ['idle', 'error', 'paused'].includes(status),
    canPause: ['running', 'waiting'].includes(status),
    canStop: ['running', 'waiting', 'paused'].includes(status)
  };
}

export function createDefaultCampaign(db) {
  const exists = db.prepare('SELECT id FROM campaigns WHERE id = 1').get();
  if (exists) return;
  db.prepare(`
    INSERT INTO campaigns
      (id, name, daily_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end)
    VALUES
      (1, 'Первая рассылка', 100, 15, 40, '09:00', '21:00')
  `).run();
}

export function saveCampaign(db, input) {
  const campaign = {
    name: stringValue(input.name, 'Рассылка'),
    dailyLimit: positiveInteger(input.dailyLimit ?? input.daily_limit, 100),
    minIntervalMinutes: nonNegativeInteger(input.minIntervalMinutes ?? input.min_interval_minutes, 15),
    maxIntervalMinutes: nonNegativeInteger(input.maxIntervalMinutes ?? input.max_interval_minutes, 40),
    scheduleStart: timeValue(input.scheduleStart ?? input.schedule_start, '09:00'),
    scheduleEnd: timeValue(input.scheduleEnd ?? input.schedule_end, '21:00')
  };

  if (campaign.maxIntervalMinutes < campaign.minIntervalMinutes) {
    campaign.maxIntervalMinutes = campaign.minIntervalMinutes;
  }

  db.prepare(`
    UPDATE campaigns
    SET name = ?, daily_limit = ?, min_interval_minutes = ?, max_interval_minutes = ?,
        schedule_start = ?, schedule_end = ?
    WHERE id = 1
  `).run(
    campaign.name,
    campaign.dailyLimit,
    campaign.minIntervalMinutes,
    campaign.maxIntervalMinutes,
    campaign.scheduleStart,
    campaign.scheduleEnd
  );
  logEvent(db, 'info', 'Настройки рассылки сохранены');
  return getCampaign(db);
}

export function upsertAccount(db, account) {
  db.prepare(`
    INSERT INTO accounts (id, username, profile_dir, connected, updated_at)
    VALUES (1, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      profile_dir = excluded.profile_dir,
      connected = excluded.connected,
      updated_at = excluded.updated_at
  `).run(account.username, account.profileDir, account.connected ? 1 : 0, nowIso());
}

export function importRows(db, rows) {
  const statement = db.prepare(`
    INSERT INTO messages (instagram_username, profile_url, message_text, status, created_at)
    VALUES (?, ?, ?, 'waiting', ?)
  `);
  const duplicate = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE instagram_username = ? AND message_text = ?
      AND status IN ('waiting','scheduled','processing','success')
  `);
  let inserted = 0;
  db.exec('BEGIN');
  try {
    for (const item of rows) {
      const username = String(item.username || '').trim().replace(/^@/, '');
      const message = String(item.message || '').trim();
      if (!username || !message) continue;
      if (duplicate.get(username, message).count > 0) continue;
      statement.run(username, `https://www.instagram.com/${username}/`, message, nowIso());
      inserted += 1;
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return inserted;
}

export function getDashboard(db) {
  const account = db.prepare('SELECT username, profile_dir AS profileDir, connected FROM accounts WHERE id = 1').get();
  const campaign = getCampaign(db);
  const messages = db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 300').all();
  const nextMessage = db.prepare("SELECT * FROM messages WHERE status = 'waiting' ORDER BY id ASC LIMIT 1").get() || null;
  const state = db.prepare(`
    SELECT status, step, current_message_id AS currentMessageId, next_run_at AS nextRunAt
    FROM worker_state WHERE id = 1
  `).get();
  const count = status => db.prepare('SELECT COUNT(*) AS count FROM messages WHERE status = ?').get(status).count;
  const sentToday = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE status = 'success' AND date(sent_at) = date('now')
  `).get().count;
  const events = db.prepare(`
    SELECT id, level, message, message_id AS messageId, created_at AS createdAt
    FROM event_logs ORDER BY id DESC LIMIT 100
  `).all();

  return {
    account: account ? { ...account, connected: Boolean(account.connected) } : null,
    campaign,
    messages,
    nextMessage,
    workerState: { ...workerState(state?.status, state?.step), ...state },
    events,
    stats: {
      waiting: count('waiting'),
      processing: count('processing'),
      failed: count('failed'),
      success: count('success'),
      cancelled: count('cancelled'),
      sentToday
    }
  };
}

export function getCampaign(db) {
  return db.prepare(`
    SELECT name, daily_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end, last_run_at
    FROM campaigns WHERE id = 1
  `).get();
}

export function setWorkerState(db, status, step, currentMessageId = null, nextRunAt = null) {
  db.prepare(`
    INSERT INTO worker_state (id, status, step, current_message_id, next_run_at, updated_at)
    VALUES (1, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      step = excluded.step,
      current_message_id = excluded.current_message_id,
      next_run_at = excluded.next_run_at,
      updated_at = excluded.updated_at
  `).run(status, step, currentMessageId, nextRunAt, nowIso());
}

export function logEvent(db, level, message, messageId = null) {
  db.prepare(`
    INSERT INTO event_logs (level, message, message_id, created_at)
    VALUES (?, ?, ?, ?)
  `).run(level, message, messageId, nowIso());
}

export function retryFailed(db) {
  const result = db.prepare("UPDATE messages SET status = 'waiting', error = NULL, next_run_at = NULL WHERE status = 'failed'").run();
  logEvent(db, 'info', `Ошибки возвращены в очередь: ${result.changes}`);
  return result.changes;
}

export function updateMessageStatus(db, id, status, error = null) {
  const result = db.prepare('UPDATE messages SET status = ?, error = ?, next_run_at = NULL WHERE id = ?').run(status, error, id);
  if (!result.changes) throw new Error('Сообщение не найдено');
  logEvent(db, 'info', `Сообщение #${id}: ${status}`, id);
}

export function deleteMessage(db, id) {
  const result = db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  if (!result.changes) throw new Error('Сообщение не найдено');
  logEvent(db, 'warning', `Сообщение #${id} удалено`, id);
}

function stringValue(value, fallback) {
  const text = String(value || '').trim();
  return text || fallback;
}

function positiveInteger(value, fallback) {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function nonNegativeInteger(value, fallback) {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function timeValue(value, fallback) {
  const text = String(value || '').trim();
  return /^\d{2}:\d{2}$/.test(text) ? text : fallback;
}
