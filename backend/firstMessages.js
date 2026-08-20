import { randomUUID } from 'node:crypto';
import { getAppIdentity } from './identity.js';
import { stringValue } from './valueUtils.js';
import { softDeleteFirstMessageInPostgres, upsertFirstMessageInPostgres } from './postgresFirstMessages.js';

const ALLOWED_STATUSES = new Set(['active', 'draft', 'archived', 'deleted']);
const MAX_TEXT_LENGTH = 800;
const MIN_TEXT_LENGTH = 10;
const LINK_PATTERN = /(^|[\s([{<])((https?:\/\/|www\.)\S+|([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#]\S*)?)/i;

export function listFirstMessages(db, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  return db.prepare(`
    SELECT
      template_id AS id,
      name,
      text,
      status,
      sent_count AS sentCount,
      postgres_sync_status AS postgresSyncStatus,
      postgres_sync_error AS postgresSyncError,
      postgres_synced_at AS postgresSyncedAt,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM first_message_templates
    WHERE workspace_id = ? AND instagram_profile_id = ? AND status <> 'deleted'
    ORDER BY updated_at DESC, id DESC
  `).all(workspaceId, instagramProfileId);
}

export async function saveFirstMessage(db, input, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  const template = normalizeTemplate(input);
  const existing = db.prepare(`
    SELECT sent_count AS sentCount, created_at AS createdAt
    FROM first_message_templates
    WHERE workspace_id = ? AND instagram_profile_id = ? AND template_id = ?
  `).get(workspaceId, instagramProfileId, template.id);
  const now = new Date().toISOString();
  const message = {
    ...template,
    workspaceId,
    instagramProfileId,
    sentCount: existing?.sentCount || 0,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
  db.prepare(`
    INSERT INTO first_message_templates
      (workspace_id, instagram_profile_id, template_id, name, text, status, sent_count,
       postgres_sync_status, postgres_sync_error, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)
    ON CONFLICT(workspace_id, instagram_profile_id, template_id) DO UPDATE SET
      name = excluded.name,
      text = excluded.text,
      status = excluded.status,
      postgres_sync_status = 'pending',
      postgres_sync_error = NULL,
      updated_at = excluded.updated_at
  `).run(
    workspaceId,
    instagramProfileId,
    template.id,
    template.name,
    template.text,
    template.status,
    message.sentCount,
    message.createdAt,
    now
  );
  await syncSavedMessage(db, message);
  return listFirstMessages(db, instagramProfileId).find(item => item.id === template.id);
}

export async function deleteFirstMessage(db, id, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  const updatedAt = new Date().toISOString();
  const result = db.prepare(`
    UPDATE first_message_templates
    SET status = 'deleted', postgres_sync_status = 'pending',
        postgres_sync_error = NULL, updated_at = ?
    WHERE workspace_id = ? AND instagram_profile_id = ? AND template_id = ?
  `).run(updatedAt, workspaceId, instagramProfileId, id);
  if (!result.changes) throw new Error('Первое сообщение не найдено');
  try {
    await softDeleteFirstMessageInPostgres({ workspaceId, instagramProfileId, id, updatedAt });
    markSynced(db, workspaceId, instagramProfileId, id, updatedAt);
  } catch (error) {
    markSyncFailed(db, workspaceId, instagramProfileId, id, error);
  }
  return true;
}

async function syncSavedMessage(db, message) {
  try {
    await upsertFirstMessageInPostgres(message);
    markSynced(db, message.workspaceId, message.instagramProfileId, message.id, message.updatedAt);
  } catch (error) {
    markSyncFailed(db, message.workspaceId, message.instagramProfileId, message.id, error);
  }
}

function markSynced(db, workspaceId, instagramProfileId, id, syncedAt) {
  db.prepare(`
    UPDATE first_message_templates
    SET postgres_sync_status = 'synced', postgres_sync_error = NULL, postgres_synced_at = ?
    WHERE workspace_id = ? AND instagram_profile_id = ? AND template_id = ?
  `).run(syncedAt, workspaceId, instagramProfileId, id);
}

function markSyncFailed(db, workspaceId, instagramProfileId, id, error) {
  db.prepare(`
    UPDATE first_message_templates
    SET postgres_sync_status = 'pending', postgres_sync_error = ?
    WHERE workspace_id = ? AND instagram_profile_id = ? AND template_id = ?
  `).run(error.message || String(error), workspaceId, instagramProfileId, id);
}

function normalizeTemplate(input) {
  const id = stringValue(input.id || input.templateId || `msg_${randomUUID()}`);
  const name = stringValue(input.name);
  const text = String(input.text || '').trim();
  const status = stringValue(input.status || 'active');
  const hasLinks = LINK_PATTERN.test(text);

  if (!name) throw new Error('Введите название сообщения');
  if (!text) throw new Error('Введите текст сообщения');
  if (text.length < MIN_TEXT_LENGTH) throw new Error('Текст слишком короткий');
  if (text.length > MAX_TEXT_LENGTH) throw new Error('Текст длиннее 800 символов. Сократите его перед сохранением');
  if (hasLinks) throw new Error('Нельзя отправлять ссылки в первом сообщении. Высокий риск бана аккаунта');
  if (!ALLOWED_STATUSES.has(status)) throw new Error('Выберите корректный статус сообщения');

  return { id, name, text, status };
}
