import { randomUUID } from 'node:crypto';
import { getAppIdentity } from './identity.js';
import { listCommentersForMailing } from './postgresBases.js';
import { logEvent, nowIso } from './services.js';
import { normalizeMailingSettings } from './mailingPolicy.js';
import { stringValue } from './valueUtils.js';

const SEND_MODES = new Set(['new', 'all']);
const UNIQUE_MODES = new Set(['partial', 'full']);

export async function createMailing(db, input, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  const mailingId = stringValue(input.mailingId || input.mailing_id || `mailing_${randomUUID()}`);
  const baseId = stringValue(input.baseId || input.base_id);
  const templateId = stringValue(input.firstMessageId || input.first_message_template_id || input.templateId);
  const sendMode = stringValue(input.sendMode || input.send_mode || 'new');
  const uniqueness = stringValue(input.uniqueness || 'partial');
  const settings = normalizeMailingSettings(input);

  if (!baseId) throw new Error('Выберите базу для рассылки');
  if (!templateId) throw new Error('Выберите первое сообщение');
  if (!SEND_MODES.has(sendMode)) throw new Error('Выберите корректный способ отправки');
  if (!UNIQUE_MODES.has(uniqueness)) throw new Error('Выберите корректную уникальность текста');
  const account = db.prepare('SELECT connected FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (!account) throw new Error('Instagram профиль не найден');
  if (!account.connected) throw new Error('Сначала подключите Instagram аккаунт');

  const template = db.prepare(`
    SELECT template_id AS id, name, text, status
    FROM first_message_templates
    WHERE workspace_id = ? AND instagram_profile_id = ? AND template_id = ? AND status <> 'deleted'
  `).get(workspaceId, instagramProfileId, templateId);
  if (!template) throw new Error('Первое сообщение не найдено');
  if (template.status !== 'active') throw new Error('Для рассылки выберите активное первое сообщение');

  const commenters = await listCommentersForMailing(db, instagramProfileId, baseId);
  if (!commenters.length) throw new Error('В выбранной базе нет комментаторов');

  const seen = new Set();
  const recipients = commenters
    .map(commenter => normalizeRecipient(commenter))
    .filter(recipient => {
      const key = recipient.username.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  if (!recipients.length) throw new Error('Нет новых получателей для выбранного режима');

  const baseName = stringValue(input.baseName || input.base_name) || stringValue(input.selectedBaseName) || 'База комментаторов';
  const createdAt = nowIso();
  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO mailings
        (workspace_id, instagram_profile_id, mailing_id, base_id, base_name,
         first_message_template_id, first_message_name, first_message_text,
         send_mode, uniqueness, daily_limit, hourly_limit, min_interval_minutes,
         max_interval_minutes, schedule_start, schedule_end, status, total_count,
         created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)
    `).run(
      workspaceId,
      instagramProfileId,
      mailingId,
      baseId,
      baseName,
      template.id,
      template.name,
      template.text,
      sendMode,
      uniqueness,
      settings.dailyLimit,
      settings.hourlyLimit,
      settings.minIntervalMinutes,
      settings.maxIntervalMinutes,
      settings.scheduleStart,
      settings.scheduleEnd,
      recipients.length,
      createdAt,
      createdAt
    );

    const insertRecipient = db.prepare(`
      INSERT OR IGNORE INTO mailing_recipients
        (workspace_id, instagram_profile_id, mailing_id, recipient_id, base_id,
         username, profile_url, comment_text, raw_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)
    `);
    for (const recipient of recipients) {
      insertRecipient.run(
        workspaceId,
        instagramProfileId,
        mailingId,
        `recipient_${randomUUID()}`,
        baseId,
        recipient.username,
        recipient.profileUrl,
        recipient.commentText,
        JSON.stringify(recipient.raw || {}),
        createdAt,
        createdAt
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  logEvent(db, instagramProfileId, 'success', `Рассылка "${baseName}" создана в безопасном режиме`);
  return getMailing(db, instagramProfileId, mailingId);
}

export function listMailings(db, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  const rows = db.prepare(`
    SELECT *
    FROM mailings
    WHERE workspace_id = ? AND instagram_profile_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  `).all(workspaceId, instagramProfileId);
  return rows.map(normalizeMailingRow);
}

export function getMailing(db, instagramProfileId, mailingId) {
  const workspaceId = getAppIdentity(db).workspaceId;
  const row = db.prepare(`
    SELECT *
    FROM mailings
    WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
  `).get(workspaceId, instagramProfileId, mailingId);
  if (!row) throw new Error('Рассылка не найдена');
  return normalizeMailingRow(row);
}

export function listMailingRecipients(db, instagramProfileId, mailingId) {
  const workspaceId = getAppIdentity(db).workspaceId;
  return db.prepare(`
    SELECT
      recipient_id AS id,
      username,
      profile_url AS profileUrl,
      comment_text AS commentText,
      status,
      attempts,
      error,
      generated_message_text AS generatedMessageText,
      generation_status AS generationStatus,
      generation_error AS generationError,
      review_status AS reviewStatus,
      edited_message_text AS editedMessageText,
      COALESCE(edited_message_text, generated_message_text) AS effectiveMessageText,
      send_status AS sendStatus,
      postgres_sync_status AS postgresSyncStatus,
      postgres_sync_error AS postgresSyncError,
      screenshot_bytes AS screenshotBytes,
      checked_at AS checkedAt,
      generated_at AS generatedAt,
      sent_at AS sentAt
    FROM mailing_recipients
    WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
    ORDER BY id ASC
    LIMIT 300
  `).all(workspaceId, instagramProfileId, mailingId);
}

export function setMailingStatus(db, instagramProfileId, mailingId, status, error = '') {
  const workspaceId = getAppIdentity(db).workspaceId;
  const now = nowIso();
  const result = db.prepare(`
    UPDATE mailings
    SET status = ?, last_error = ?, updated_at = ?,
        started_at = COALESCE(started_at, CASE WHEN ? = 'running' THEN ? ELSE started_at END),
        finished_at = CASE WHEN ? IN ('completed','failed','stopped') THEN ? ELSE finished_at END
    WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
  `).run(status, error || null, now, status, now, status, now, workspaceId, instagramProfileId, mailingId);
  if (!result.changes) throw new Error('Рассылка не найдена');
  recalculateMailingCounts(db, mailingId);
}

export function updateRecipientDryRunResult(db, recipientId, result) {
  const now = nowIso();
  const status = result.status || 'failed';
  db.prepare(`
    UPDATE mailing_recipients
    SET status = ?,
        attempts = attempts + 1,
        error = ?,
        screenshot_bytes = ?,
        profile_json = ?,
        prepared_payload_json = ?,
        generated_message_text = ?,
        generation_status = ?,
        generation_error = ?,
        n8n_response_json = ?,
        postgres_sync_status = ?,
        postgres_sync_error = ?,
        checked_at = ?,
        generated_at = COALESCE(?, generated_at),
        review_status = CASE WHEN ? = 'ready_to_send' THEN 'pending' ELSE review_status END,
        send_status = CASE
          WHEN ? = 'ready_to_send' THEN 'pending_review'
          WHEN ? = 'failed' THEN 'failed'
          ELSE send_status
        END,
        updated_at = ?
    WHERE recipient_id = ?
  `).run(
    status,
    result.error || null,
    result.screenshotBytes || 0,
    result.profile ? JSON.stringify(result.profile) : null,
    result.preparedPayload ? JSON.stringify(result.preparedPayload) : null,
    result.generatedMessageText || null,
    result.generationStatus || null,
    result.generationError || null,
    result.n8nResponse ? JSON.stringify(result.n8nResponse) : null,
    result.postgresSyncStatus || null,
    result.postgresSyncError || null,
    now,
    result.generatedAt || null,
    status,
    status,
    status,
    now,
    recipientId
  );
  const row = db.prepare('SELECT mailing_id AS mailingId FROM mailing_recipients WHERE recipient_id = ?').get(recipientId);
  if (row?.mailingId) recalculateMailingCounts(db, row.mailingId);
}

export function markRecipientChecking(db, recipientId) {
  db.prepare(`
    UPDATE mailing_recipients
    SET status = 'checking', generation_status = 'opening_profile',
        last_attempt_at = ?, updated_at = ?
    WHERE recipient_id = ?
  `).run(nowIso(), nowIso(), recipientId);
}

export function nextMailingRecipients(db, instagramProfileId, mailingId, limit) {
  const workspaceId = getAppIdentity(db).workspaceId;
  return db.prepare(`
    SELECT
      r.recipient_id AS recipientId,
      r.username,
      r.profile_url AS profileUrl,
      r.comment_text AS commentText,
      r.raw_json AS rawJson,
      m.mailing_id AS mailingId,
      m.base_id AS baseId,
      m.base_name AS baseName,
      m.first_message_template_id AS templateId,
      m.first_message_name AS templateName,
      m.first_message_text AS templateText,
      m.send_mode AS sendMode,
      m.uniqueness
    FROM mailing_recipients r
    JOIN mailings m ON m.mailing_id = r.mailing_id
    WHERE r.workspace_id = ? AND r.instagram_profile_id = ?
      AND r.mailing_id = ? AND r.status = 'queued'
    ORDER BY r.id ASC
    LIMIT ?
  `).all(workspaceId, instagramProfileId, mailingId, limit);
}

export function recalculateMailingCounts(db, mailingId) {
  const counts = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('ready_to_send','failed','skipped','sent') THEN 1 ELSE 0 END) AS checked,
      SUM(CASE WHEN status = 'ready_to_send' THEN 1 ELSE 0 END) AS ready,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped,
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN status IN ('queued','checking') THEN 1 ELSE 0 END) AS pending
    FROM mailing_recipients
    WHERE mailing_id = ?
  `).get(mailingId);
  const noPending = Number(counts.pending || 0) === 0;
  const nextStatus = noPending
    ? (Number(counts.ready || 0) + Number(counts.sent || 0) + Number(counts.skipped || 0) > 0 ? 'completed' : 'failed')
    : null;
  db.prepare(`
    UPDATE mailings
    SET total_count = ?, checked_count = ?, ready_count = ?, failed_count = ?,
        skipped_count = ?, sent_count = ?, updated_at = ?,
        status = CASE WHEN ? IS NOT NULL AND status = 'running' THEN ? ELSE status END,
        finished_at = CASE WHEN ? IS NOT NULL AND status = 'running' THEN ? ELSE finished_at END
    WHERE mailing_id = ?
  `).run(
    Number(counts.total || 0),
    Number(counts.checked || 0),
    Number(counts.ready || 0),
    Number(counts.failed || 0),
    Number(counts.skipped || 0),
    Number(counts.sent || 0),
    nowIso(),
    nextStatus,
    nextStatus,
    nextStatus,
    nowIso(),
    mailingId
  );
}

function normalizeRecipient(commenter) {
  const username = stringValue(commenter.username).replace(/^@/, '');
  return {
    username,
    profileUrl: commenter.profileUrl || (username ? `https://www.instagram.com/${username}/` : ''),
    commentText: commenter.commentText || '',
    raw: commenter.raw || commenter
  };
}

function normalizeMailingRow(row) {
  return {
    id: row.mailing_id,
    baseId: row.base_id,
    baseName: row.base_name,
    firstMessageId: row.first_message_template_id,
    firstMessageName: row.first_message_name,
    sendMode: row.send_mode,
    uniqueness: row.uniqueness,
    dailyLimit: row.daily_limit,
    hourlyLimit: row.hourly_limit,
    minIntervalMinutes: row.min_interval_minutes,
    maxIntervalMinutes: row.max_interval_minutes,
    scheduleStart: row.schedule_start,
    scheduleEnd: row.schedule_end,
    status: row.status,
    totalCount: row.total_count,
    checkedCount: row.checked_count,
    readyCount: row.ready_count,
    failedCount: row.failed_count,
    skippedCount: row.skipped_count,
    sentCount: row.sent_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  };
}
