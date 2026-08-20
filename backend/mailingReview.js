import { getAppIdentity } from './identity.js';
import { validateGeneratedMessage } from './mailingPolicy.js';
import { nowIso } from './services.js';
import { recalculateMailingCounts } from './mailings.js';

const ACTIONS = new Set(['approve', 'approve_all', 'edit', 'exclude', 'retry']);

export function reviewMailingRecipient(db, instagramProfileId, input) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getAppIdentity(db).workspaceId;
  const mailingId = String(input.mailingId || input.mailing_id || '').trim();
  const recipientId = String(input.recipientId || input.recipient_id || '').trim();
  const action = String(input.action || '').trim();
  if (!mailingId) throw new Error('Рассылка не выбрана');
  if (!ACTIONS.has(action)) throw new Error('Неизвестное действие проверки');
  if (action === 'approve_all') return approveAll(db, workspaceId, instagramProfileId, mailingId);
  if (!recipientId) throw new Error('Получатель не выбран');

  const recipient = db.prepare(`
    SELECT status, generated_message_text AS generatedMessageText,
      edited_message_text AS editedMessageText, send_status AS sendStatus
    FROM mailing_recipients
    WHERE workspace_id = ? AND instagram_profile_id = ?
      AND mailing_id = ? AND recipient_id = ?
  `).get(workspaceId, instagramProfileId, mailingId, recipientId);
  if (!recipient) throw new Error('Получатель не найден');
  if (recipient.status === 'sent' || recipient.sendStatus === 'sent') {
    throw new Error('Отправленное сообщение изменять нельзя');
  }

  if (action === 'approve') {
    const message = recipient.editedMessageText || recipient.generatedMessageText;
    const validation = validateGeneratedMessage(message);
    if (!validation.ok) throw new Error(validation.error);
    db.prepare(`
      UPDATE mailing_recipients
      SET review_status = 'approved', send_status = 'approved', error = NULL, updated_at = ?
      WHERE recipient_id = ?
    `).run(nowIso(), recipientId);
  }

  if (action === 'edit') {
    const validation = validateGeneratedMessage(input.messageText ?? input.message_text);
    if (!validation.ok) throw new Error(validation.error);
    db.prepare(`
      UPDATE mailing_recipients
      SET edited_message_text = ?, review_status = 'pending',
          send_status = 'pending_review', error = NULL, updated_at = ?
      WHERE recipient_id = ?
    `).run(validation.message, nowIso(), recipientId);
  }

  if (action === 'exclude') {
    db.prepare(`
      UPDATE mailing_recipients
      SET status = 'skipped', review_status = 'excluded', send_status = 'not_ready',
          error = 'Исключен вручную', updated_at = ?
      WHERE recipient_id = ?
    `).run(nowIso(), recipientId);
  }

  if (action === 'retry') {
    db.prepare(`
      UPDATE mailing_recipients
      SET status = 'queued', generation_status = 'queued', generation_error = NULL,
          error = NULL, review_status = 'pending', edited_message_text = NULL,
          send_status = 'not_ready', next_attempt_at = NULL, updated_at = ?
      WHERE recipient_id = ?
    `).run(nowIso(), recipientId);
    db.prepare(`
      UPDATE mailings SET status = 'queued', last_error = NULL, finished_at = NULL, updated_at = ?
      WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
    `).run(nowIso(), workspaceId, instagramProfileId, mailingId);
  }

  recalculateMailingCounts(db, mailingId);
  return { ok: true };
}

function approveAll(db, workspaceId, instagramProfileId, mailingId) {
  const rows = db.prepare(`
    SELECT recipient_id AS id, COALESCE(edited_message_text, generated_message_text) AS message
    FROM mailing_recipients
    WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
      AND status = 'ready_to_send' AND review_status <> 'excluded'
  `).all(workspaceId, instagramProfileId, mailingId);
  if (!rows.length) throw new Error('Нет готовых сообщений для подтверждения');
  const invalid = rows.find(row => !validateGeneratedMessage(row.message).ok);
  if (invalid) throw new Error('В очереди есть сообщение, которое нельзя подтвердить');
  const result = db.prepare(`
    UPDATE mailing_recipients
    SET review_status = 'approved', send_status = 'approved', error = NULL, updated_at = ?
    WHERE workspace_id = ? AND instagram_profile_id = ? AND mailing_id = ?
      AND status = 'ready_to_send' AND review_status <> 'excluded'
  `).run(nowIso(), workspaceId, instagramProfileId, mailingId);
  return { ok: true, changed: result.changes };
}
