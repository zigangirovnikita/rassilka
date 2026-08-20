import { getAppIdentity } from '../backend/identity.js';
import {
  markRecipientChecking,
  nextMailingRecipients,
  setMailingStatus,
  updateRecipientDryRunResult
} from '../backend/mailings.js';
import { saveGeneratedMessageInPostgres } from '../backend/postgresGeneratedMessages.js';
import { logEvent } from '../backend/services.js';
import { isInsideMoscowSchedule, validateGeneratedMessage } from '../backend/mailingPolicy.js';
import { openChromeContext } from './instagramWorker.js';

const PROFILE_WAIT_MS = 3500;
const WEBHOOK_TIMEOUT_MS = 60_000;
const WEBHOOK_RETRY_DELAY_MS = Number(process.env.MESSAGE_ADAPTER_RETRY_DELAY_MS || 5 * 60_000);
const MESSAGE_ADAPTER_WEBHOOK_URL = process.env.MESSAGE_ADAPTER_WEBHOOK_URL || 'https://n8n.marketologii.ru/webhook/skrin_i_opisanie_123';

export async function runMailingDryRun(db, appRoot, instagramProfileId, mailingId, control = {}) {
  const account = db.prepare('SELECT connected, profile_dir AS profileDir FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (!account?.connected) throw new Error('Сначала подключите Instagram аккаунт');

  const mailing = db.prepare(`
    SELECT daily_limit AS dailyLimit, schedule_start AS scheduleStart, schedule_end AS scheduleEnd
    FROM mailings
    WHERE instagram_profile_id = ? AND mailing_id = ?
  `).get(instagramProfileId, mailingId);
  if (!mailing) throw new Error('Рассылка не найдена');
  if (!isInsideMoscowSchedule(mailing.scheduleStart, mailing.scheduleEnd)) {
    setMailingStatus(db, instagramProfileId, mailingId, 'queued', 'Сейчас вне рабочего времени');
    return;
  }

  setMailingStatus(db, instagramProfileId, mailingId, 'running');
  const identity = getAppIdentity(db);
  const recipients = nextMailingRecipients(db, instagramProfileId, mailingId, mailing.dailyLimit);
  if (!recipients.length) {
    setMailingStatus(db, instagramProfileId, mailingId, 'completed');
    return;
  }

  const context = await openChromeContext(appRoot, account.profileDir);
  try {
    const page = context.pages()[0] || await context.newPage();
    for (const recipient of recipients) {
      if (control.stop || control.pause) break;
      if (!isInsideMoscowSchedule(mailing.scheduleStart, mailing.scheduleEnd)) {
        setMailingStatus(db, instagramProfileId, mailingId, 'queued', 'Рабочее время закончилось');
        break;
      }
      markRecipientChecking(db, recipient.recipientId);
      logEvent(db, instagramProfileId, 'info', `Проверка профиля @${recipient.username}`, null);
      const result = await inspectRecipient(page, identity, instagramProfileId, recipient, control);
      updateRecipientDryRunResult(db, recipient.recipientId, result);
      if (result.stopMailing) {
        setMailingStatus(db, instagramProfileId, mailingId, 'failed', result.error);
        break;
      }
    }
  } finally {
    await context.close().catch(() => {});
  }

  if (control.pause) setMailingStatus(db, instagramProfileId, mailingId, 'paused');
  if (control.stop) setMailingStatus(db, instagramProfileId, mailingId, 'stopped');
  if (!control.pause && !control.stop) {
    const pending = db.prepare(`
      SELECT COUNT(*) AS count FROM mailing_recipients
      WHERE instagram_profile_id = ? AND mailing_id = ? AND status = 'queued'
    `).get(instagramProfileId, mailingId).count;
    if (pending > 0) setMailingStatus(db, instagramProfileId, mailingId, 'queued', 'Остались сообщения следующей порции');
  }
}

async function inspectRecipient(page, identity, instagramProfileId, recipient, control) {
  try {
    await page.goto(recipient.profileUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(PROFILE_WAIT_MS);

    const pageState = await inspectPageState(page);
    if (pageState.loginRequired) {
      const error = new Error('Instagram просит повторно войти в аккаунт');
      error.code = 'LOGIN_REQUIRED';
      throw error;
    }
    if (pageState.notFound) return skippedResult('Профиль не найден');
    if (!pageState.canMessage) return skippedResult('Кнопка сообщения недоступна');
    const screenshot = await page.screenshot({ type: 'jpeg', quality: 74, fullPage: false });
    if (!screenshot.length) throw new Error('Не удалось сделать скриншот профиля');
    const preparedPayload = buildMessageAdapterPayload(identity, instagramProfileId, recipient, screenshot);
    const n8nResponse = await requestAdaptedMessage(preparedPayload, control);
    validateAdapterIdentity(n8nResponse, preparedPayload);
    const validation = validateGeneratedMessage(n8nResponse.message_text);
    const generatedMessageText = validation.ok ? validation.message : '';
    const generatedAt = new Date().toISOString();
    const generationStatus = n8nResponse.ok && validation.ok ? 'generated' : 'failed';
    const generationError = generationStatus === 'generated' ? '' : (n8nResponse.reason || validation.error);
    const postgresSync = await syncGeneratedMessageToPostgres({
      identity,
      instagramProfileId,
      recipient,
      generatedMessageText,
      generationStatus,
      generationError,
      n8nResponse,
      generatedAt
    });

    return {
      status: generationStatus === 'generated' ? 'ready_to_send' : 'failed',
      error: generationError || null,
      profile: null,
      screenshotBytes: screenshot.length,
      preparedPayload: withoutScreenshotData(preparedPayload),
      generatedMessageText,
      generationStatus,
      generationError,
      n8nResponse,
      generatedAt,
      postgresSyncStatus: postgresSync.ok ? 'synced' : 'failed',
      postgresSyncError: postgresSync.error || ''
    };
  } catch (error) {
    return {
      status: 'failed',
      error: error.message || String(error),
      profile: null,
      screenshotBytes: 0,
      preparedPayload: withoutScreenshotData(buildMessageAdapterPayload(identity, instagramProfileId, recipient, Buffer.alloc(0))),
      stopMailing: error.code === 'LOGIN_REQUIRED'
    };
  }
}

export function buildMessageAdapterPayload(identity, instagramProfileId, recipient, screenshot) {
  return {
    event: 'mailing.message.prepare',
    workspace_id: identity.workspaceId,
    instagram_profile_id: instagramProfileId,
    mailing_id: recipient.mailingId,
    recipient_id: recipient.recipientId,
    base_id: recipient.baseId,
    base_name: recipient.baseName,
    first_message_template_id: recipient.templateId,
    first_message_name: recipient.templateName,
    first_message_text: recipient.templateText,
    send_mode: recipient.sendMode,
    uniqueness: recipient.uniqueness,
    commenter: {
      username: recipient.username,
      comment_text: recipient.commentText
    },
    screenshot: {
      contentType: 'image/jpeg',
      encoding: 'base64',
      bytes: screenshot.length,
      data: screenshot.toString('base64')
    },
    safety: {
      dry_run: true,
      real_instagram_send_allowed: false
    },
    created_at: new Date().toISOString()
  };
}

async function requestAdaptedMessage(payload, control) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
    try {
      const response = await fetch(MESSAGE_ADAPTER_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const text = await response.text();
      let body;
      try { body = JSON.parse(text); } catch { body = { ok: false, reason: text || 'Сервис адаптации вернул пустой ответ' }; }
      if (!response.ok) throw new Error(`Сервис адаптации временно недоступен (${response.status})`);
      return body || { ok: false, reason: 'Сервис адаптации вернул пустой ответ' };
    } catch (error) {
      lastError = error.name === 'AbortError' ? new Error('Сервис адаптации не ответил за 60 секунд') : error;
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 1 && !control.stop && !control.pause) {
      await waitInterruptibly(WEBHOOK_RETRY_DELAY_MS, control);
    }
    if (control.stop || control.pause) break;
  }
  throw lastError || new Error('Не удалось получить адаптированное сообщение');
}

function validateAdapterIdentity(response, payload) {
  const meta = response?.meta || {};
  const pairs = [
    ['mailing_id', payload.mailing_id],
    ['recipient_id', payload.recipient_id],
    ['instagram_profile_id', payload.instagram_profile_id]
  ];
  for (const [key, expected] of pairs) {
    if (!meta[key] || String(meta[key]) !== String(expected)) {
      throw new Error('Ответ сервиса адаптации относится к другой рассылке или получателю');
    }
  }
}

function skippedResult(error) {
  return {
    status: 'skipped', error, profile: null, screenshotBytes: 0,
    generationStatus: 'skipped', generationError: error
  };
}

async function waitInterruptibly(milliseconds, control) {
  const until = Date.now() + Math.max(0, milliseconds);
  while (Date.now() < until) {
    if (control.stop || control.pause) return;
    await new Promise(resolve => setTimeout(resolve, Math.min(1000, until - Date.now())));
  }
}

async function syncGeneratedMessageToPostgres({ identity, instagramProfileId, recipient, generatedMessageText, generationStatus, generationError, n8nResponse, generatedAt }) {
  try {
    await saveGeneratedMessageInPostgres({
      workspaceId: identity.workspaceId,
      instagramProfileId,
      mailingId: recipient.mailingId,
      recipientId: recipient.recipientId,
      baseId: recipient.baseId,
      username: recipient.username,
      profileUrl: recipient.profileUrl,
      firstMessageTemplateId: recipient.templateId,
      generatedMessageText,
      generationStatus,
      generationError,
      n8nResponse,
      dryRunSafe: true,
      createdAt: generatedAt,
      updatedAt: generatedAt,
      generatedAt
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

function withoutScreenshotData(payload) {
  return {
    ...payload,
    screenshot: {
      ...payload.screenshot,
      data: null
    }
  };
}

async function inspectPageState(page) {
  return page.evaluate(() => {
    const text = document.body?.innerText || '';
    const buttons = [...document.querySelectorAll('button, [role="button"], a[role="link"]')]
      .map(element => (element.innerText || element.getAttribute('aria-label') || '').trim())
      .filter(Boolean);
    const canMessage = buttons.some(label => /message|сообщение|написать/i.test(label));
    const loginRequired = /log in|sign up|войдите|зарегистрируйтесь/i.test(text) || location.pathname.startsWith('/accounts/login');
    const notFound = /sorry, this page isn't available|страница недоступна|not found/i.test(text);
    return { canMessage, loginRequired, notFound };
  });
}
