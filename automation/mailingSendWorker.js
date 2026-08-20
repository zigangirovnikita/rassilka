import { openChromeContext } from './instagramWorker.js';
import { isInsideMoscowSchedule, randomIntervalMs, validateGeneratedMessage } from '../backend/mailingPolicy.js';
import { logEvent, nowIso } from '../backend/services.js';
import { recalculateMailingCounts, setMailingStatus } from '../backend/mailings.js';

export function isRealSendEnabled() {
  return String(process.env.REAL_INSTAGRAM_SEND_ENABLED || '').toLowerCase() === 'true';
}

export async function runMailingSend(db, appRoot, instagramProfileId, mailingId, control = {}) {
  if (!isRealSendEnabled()) throw new Error('Реальная отправка отключена безопасным флагом');
  const account = db.prepare(`
    SELECT connected, profile_dir AS profileDir FROM accounts WHERE instagram_profile_id = ?
  `).get(instagramProfileId);
  if (!account?.connected) throw new Error('Сначала подключите Instagram аккаунт');
  const mailing = db.prepare(`
    SELECT * FROM mailings WHERE instagram_profile_id = ? AND mailing_id = ?
  `).get(instagramProfileId, mailingId);
  if (!mailing) throw new Error('Рассылка не найдена');
  if (!isInsideMoscowSchedule(mailing.schedule_start, mailing.schedule_end)) {
    setMailingStatus(db, instagramProfileId, mailingId, 'paused', 'Сейчас вне рабочего времени');
    return;
  }

  const recipients = db.prepare(`
    SELECT recipient_id AS recipientId, username, profile_url AS profileUrl,
      COALESCE(edited_message_text, generated_message_text) AS messageText
    FROM mailing_recipients
    WHERE instagram_profile_id = ? AND mailing_id = ?
      AND status = 'ready_to_send' AND review_status = 'approved' AND send_status = 'approved'
    ORDER BY id ASC
  `).all(instagramProfileId, mailingId);
  if (!recipients.length) throw new Error('Нет подтвержденных сообщений для отправки');

  setMailingStatus(db, instagramProfileId, mailingId, 'running');
  const context = await openChromeContext(appRoot, account.profileDir);
  try {
    const page = context.pages()[0] || await context.newPage();
    for (let index = 0; index < recipients.length; index += 1) {
      if (control.pause || control.stop) break;
      if (!isInsideMoscowSchedule(mailing.schedule_start, mailing.schedule_end)) {
        setMailingStatus(db, instagramProfileId, mailingId, 'paused', 'Рабочее время закончилось');
        break;
      }
      const limits = remainingLimits(db, instagramProfileId, mailing);
      if (limits.hourly <= 0 || limits.daily <= 0) {
        setMailingStatus(db, instagramProfileId, mailingId, 'paused', limits.daily <= 0 ? 'Дневной лимит исчерпан' : 'Часовой лимит исчерпан');
        break;
      }
      await sendRecipient(db, page, instagramProfileId, mailingId, recipients[index]);
      if (index < recipients.length - 1 && !control.pause && !control.stop) {
        await waitInterruptibly(randomIntervalMs(mailing.min_interval_minutes, mailing.max_interval_minutes), control);
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
  recalculateMailingCounts(db, mailingId);
  if (control.pause) setMailingStatus(db, instagramProfileId, mailingId, 'paused');
  if (control.stop) setMailingStatus(db, instagramProfileId, mailingId, 'stopped');
}

async function sendRecipient(db, page, instagramProfileId, mailingId, recipient) {
  const validation = validateGeneratedMessage(recipient.messageText);
  if (!validation.ok) return markSendFailed(db, recipient.recipientId, validation.error);
  const startedAt = nowIso();
  db.prepare(`
    UPDATE mailing_recipients
    SET send_status = 'sending', sending_started_at = ?, updated_at = ?
    WHERE recipient_id = ?
  `).run(startedAt, startedAt, recipient.recipientId);
  try {
    await page.goto(recipient.profileUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(2500);
    assertProfileUrl(page.url(), recipient.username);
    const bodyText = await page.locator('body').innerText().catch(() => '');
    if (/log in|sign up|войдите|зарегистрируйтесь/i.test(bodyText)) throw new Error('Instagram просит повторно войти в аккаунт');
    const messageButton = page.getByRole('button', { name: /^(message|сообщение|написать)$/i }).first();
    if (!(await messageButton.count())) throw new Error('Кнопка сообщения недоступна');
    await messageButton.click({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    const mainText = await page.locator('main').innerText().catch(() => '');
    if (!mainText.toLowerCase().includes(recipient.username.toLowerCase())) {
      throw new Error('Не удалось подтвердить получателя в Direct');
    }
    const textbox = page.getByRole('textbox').last();
    if (!(await textbox.count())) throw new Error('Поле ввода сообщения недоступно');
    await textbox.fill(validation.message);
    await page.keyboard.press('Enter');
    await page.locator('main').getByText(validation.message, { exact: true }).last().waitFor({ timeout: 15_000 });
    const sentAt = nowIso();
    db.prepare(`
      UPDATE mailing_recipients
      SET status = 'sent', send_status = 'sent', error = NULL, sent_at = ?, updated_at = ?
      WHERE recipient_id = ?
    `).run(sentAt, sentAt, recipient.recipientId);
    db.prepare(`
      UPDATE first_message_templates
      SET sent_count = sent_count + 1, updated_at = ?
      WHERE template_id = (SELECT first_message_template_id FROM mailings WHERE mailing_id = ?)
        AND instagram_profile_id = ?
    `).run(sentAt, mailingId, instagramProfileId);
    logEvent(db, instagramProfileId, 'success', `Первое сообщение для @${recipient.username} отправлено`);
  } catch (error) {
    markSendFailed(db, recipient.recipientId, error.message || String(error));
    logEvent(db, instagramProfileId, 'error', `Не удалось отправить сообщение для @${recipient.username}`);
  }
}

function remainingLimits(db, instagramProfileId, mailing) {
  const rows = db.prepare(`
    SELECT sent_at AS sentAt FROM mailing_recipients
    WHERE instagram_profile_id = ? AND status = 'sent' AND sent_at IS NOT NULL
  `).all(instagramProfileId);
  const now = Date.now();
  const today = moscowDateKey(new Date(now));
  const hourlySent = rows.filter(row => now - Date.parse(row.sentAt) < 60 * 60 * 1000).length;
  const dailySent = rows.filter(row => moscowDateKey(new Date(row.sentAt)) === today).length;
  return {
    hourly: Math.max(0, Number(mailing.hourly_limit || 20) - hourlySent),
    daily: Math.max(0, Number(mailing.daily_limit || 100) - dailySent)
  };
}

function markSendFailed(db, recipientId, error) {
  db.prepare(`
    UPDATE mailing_recipients
    SET status = 'failed', send_status = 'failed', error = ?, updated_at = ?
    WHERE recipient_id = ?
  `).run(error, nowIso(), recipientId);
}

function assertProfileUrl(url, username) {
  const pathname = new URL(url).pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (pathname !== String(username || '').replace(/^@/, '').toLowerCase()) {
    throw new Error('Открылся другой Instagram-профиль');
  }
}

function moscowDateKey(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date);
}

async function waitInterruptibly(milliseconds, control) {
  const until = Date.now() + milliseconds;
  while (Date.now() < until) {
    if (control.pause || control.stop) return;
    await new Promise(resolve => setTimeout(resolve, Math.min(1000, until - Date.now())));
  }
}
