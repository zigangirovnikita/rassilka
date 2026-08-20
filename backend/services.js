import { getAppIdentity } from './identity.js';
import { randomUUID } from 'node:crypto';
import {
  createLocalAccount, ensureCampaign, ensureIntegrationSettings as ensureProfileIntegrationSettings,
  ensureProfileRows, getAccount, getCampaign as getProfileCampaign, getDefaultInstagramProfileId,
  listAccounts, upsertAccount as upsertStoredAccount
} from './profileStore.js';
import { draftStatus, positiveInteger, stringValue } from './valueUtils.js';
import { normalizeMailingSettings } from './mailingPolicy.js';

const COMMENTER_BASE_WEBHOOK_URL = 'https://n8n.marketologii.ru/webhook/sbor_bazi_komentatorov_po_rilsu_4321';
const APP_SOURCE = 'rassilka_local_web';
const MAX_COMMENTERS_LIMIT = 9999;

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

export function createDefaultCampaign(db, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (instagramProfileId) ensureCampaign(db, instagramProfileId);
}

export function ensureIntegrationSettings(db, callbackUrl, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (instagramProfileId) ensureProfileIntegrationSettings(db, instagramProfileId, callbackUrl);
}

export function saveCampaign(db, input, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  ensureProfileRows(db, instagramProfileId);
  const campaign = {
    name: stringValue(input.name, 'Рассылка'),
    ...normalizeMailingSettings(input)
  };

  db.prepare(`
    UPDATE campaigns
    SET name = ?, daily_limit = ?, hourly_limit = ?, min_interval_minutes = ?, max_interval_minutes = ?,
        schedule_start = ?, schedule_end = ?
    WHERE instagram_profile_id = ?
  `).run(
    campaign.name,
    campaign.dailyLimit,
    campaign.hourlyLimit,
    campaign.minIntervalMinutes,
    campaign.maxIntervalMinutes,
    campaign.scheduleStart,
    campaign.scheduleEnd,
    instagramProfileId
  );
  logEvent(db, instagramProfileId, 'info', 'Настройки рассылки сохранены');
  return getCampaign(db, instagramProfileId);
}

export function saveIntegrationSettings(db, input, callbackUrl, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  ensureProfileIntegrationSettings(db, instagramProfileId, callbackUrl);
  const current = getIntegrationSettings(db, instagramProfileId);
  const settings = {
    metaAppId: optionalSetting(input, 'metaAppId', 'meta_app_id', current.metaAppId),
    metaAppSecret: optionalSetting(input, 'metaAppSecret', 'meta_app_secret', current.metaAppSecret),
    instagramAccountId: optionalSetting(input, 'instagramAccountId', 'instagram_account_id', current.instagramAccountId),
    metaAccessToken: optionalSetting(input, 'metaAccessToken', 'meta_access_token', current.metaAccessToken),
    metaVerifyToken: optionalSetting(input, 'metaVerifyToken', 'meta_verify_token', current.metaVerifyToken),
    apifyApiToken: optionalSetting(input, 'apifyApiToken', 'apify_api_token', current.apifyApiToken)
  };

  if (!settings.metaVerifyToken) settings.metaVerifyToken = `rassilka_${Math.random().toString(36).slice(2, 10)}`;
  db.prepare(`
    UPDATE integration_settings
    SET meta_app_id = ?, meta_app_secret = ?, instagram_account_id = ?,
        meta_access_token = ?, meta_verify_token = ?, meta_callback_url = ?,
        meta_status = ?, apify_api_token = ?, apify_status = ?, updated_at = ?
    WHERE instagram_profile_id = ?
  `).run(
    settings.metaAppId,
    settings.metaAppSecret,
    settings.instagramAccountId,
    settings.metaAccessToken,
    settings.metaVerifyToken,
    callbackUrl,
    draftStatus([settings.metaAppId, settings.metaAppSecret, settings.instagramAccountId, settings.metaAccessToken]),
    settings.apifyApiToken,
    draftStatus([settings.apifyApiToken]),
    nowIso(),
    instagramProfileId
  );
  logEvent(db, instagramProfileId, 'info', 'Настройки подключений сохранены');
  return getIntegrationSettings(db, instagramProfileId);
}

function optionalSetting(input, camelKey, snakeKey, fallback) {
  if (!Object.prototype.hasOwnProperty.call(input, camelKey) && !Object.prototype.hasOwnProperty.call(input, snakeKey)) {
    return stringValue(fallback, '');
  }
  return stringValue(input[camelKey] ?? input[snakeKey], '');
}

export function checkIntegration(db, provider, instagramProfileId = getDefaultInstagramProfileId(db)) {
  const settings = getIntegrationSettings(db, instagramProfileId);
  if (provider === 'meta') {
    const missing = [];
    if (!settings.metaAppId) missing.push('App ID');
    if (!settings.metaAppSecret) missing.push('App Secret');
    if (!settings.instagramAccountId) missing.push('Instagram Account ID');
    if (!settings.metaAccessToken) missing.push('Access Token');
    if (!settings.metaVerifyToken) missing.push('Verify Token');
    const status = missing.length ? 'missing_fields' : 'configured';
    db.prepare('UPDATE integration_settings SET meta_status = ?, updated_at = ? WHERE instagram_profile_id = ?').run(status, nowIso(), instagramProfileId);
    logEvent(db, instagramProfileId, missing.length ? 'warning' : 'success', missing.length ? 'Нужно заполнить данные подключения Instagram' : 'Подключение Instagram настроено');
    return { provider, status, missing };
  }
  if (provider === 'apify') {
    const token = settings.apifyApiToken || '';
    const status = token.length >= 20 ? 'configured' : 'missing_fields';
    db.prepare('UPDATE integration_settings SET apify_status = ?, updated_at = ? WHERE instagram_profile_id = ?').run(status, nowIso(), instagramProfileId);
    logEvent(db, instagramProfileId, status === 'configured' ? 'success' : 'warning', status === 'configured' ? 'Ключ для сбора баз сохранен' : 'Укажите ключ для сбора баз');
    return { provider, status, missing: status === 'configured' ? [] : ['Apify API Token'] };
  }
  throw new Error('Неизвестная интеграция');
}

export function upsertAccount(db, account) {
  return upsertStoredAccount(db, account);
}

export function createInstagramProfile(db, appRoot) {
  return createLocalAccount(db, appRoot);
}

export function importRows(db, rows, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const statement = db.prepare(`
    INSERT INTO messages (instagram_profile_id, instagram_username, profile_url, message_text, status, created_at)
    VALUES (?, ?, ?, ?, 'waiting', ?)
  `);
  const duplicate = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE instagram_profile_id = ? AND instagram_username = ? AND message_text = ?
      AND status IN ('waiting','scheduled','processing','success')
  `);
  let inserted = 0;
  db.exec('BEGIN');
  try {
    for (const item of rows) {
      const username = String(item.username || '').trim().replace(/^@/, '');
      const message = String(item.message || '').trim();
      if (!username || !message) continue;
      if (duplicate.get(instagramProfileId, username, message).count > 0) continue;
      statement.run(instagramProfileId, username, `https://www.instagram.com/${username}/`, message, nowIso());
      inserted += 1;
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return inserted;
}

export async function createCommenterBase(db, input, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const identity = getAppIdentity(db);
  const baseId = stringValue(input.baseId ?? input.base_id ?? input.id, '');
  const baseName = stringValue(input.name ?? input.baseName ?? input.base_name, '');
  const reelUrl = stringValue(input.reelUrl ?? input.reel_url ?? input.sourceUrl ?? input.source_url, '');
  const commentersLimit = Math.min(
    positiveInteger(input.commentersLimit ?? input.commenters_limit ?? input.limit, 100),
    MAX_COMMENTERS_LIMIT
  );
  const requestedAt = nowIso();
  const parseRunId = stringValue(input.parseRunId ?? input.parse_run_id, `run_${randomUUID()}`);
  const requestId = stringValue(input.requestId ?? input.request_id, `req_${randomUUID()}`);

  if (!baseName) throw new Error('Введите название базы');
  if (!/^https?:\/\/(www\.)?instagram\.com\/reel\/[^/?#\s]+\/?([?#].*)?$/i.test(reelUrl)) {
    throw new Error('Укажите корректную ссылку на Instagram Reels с кодом рилса');
  }
  if (!baseId) throw new Error('Не указан ID базы');

  const payload = {
    event: 'commenter_base.create',
    workspace_id: identity.workspaceId,
    instagram_profile_id: instagramProfileId,
    base_id: baseId,
    base_name: baseName,
    parse_run_id: parseRunId,
    request_id: requestId,
    app_source: APP_SOURCE,
    source_url: reelUrl,
    source_type: 'reel',
    commenters_limit: commentersLimit,
    requested_at: requestedAt
  };

  const result = await postJson(COMMENTER_BASE_WEBHOOK_URL, payload);
  logEvent(db, instagramProfileId, 'success', `Сбор базы "${baseName}" начался`);
  return {
    ok: true,
    webhookUrl: COMMENTER_BASE_WEBHOOK_URL,
    n8nStatus: result.status,
    n8nResponse: result.body,
    payload
  };
}

export function getDashboard(db, instagramProfileId = getDefaultInstagramProfileId(db)) {
  const identity = getAppIdentity(db);
  const accounts = listAccounts(db);
  const requestedAccount = accounts.find(item => item.instagramProfileId === instagramProfileId);
  const activeProfileId = requestedAccount?.instagramProfileId || accounts[0]?.instagramProfileId || '';
  if (activeProfileId) ensureProfileRows(db, activeProfileId);
  const account = getAccount(db, activeProfileId);
  const campaign = activeProfileId ? getCampaign(db, activeProfileId) : null;
  const messages = activeProfileId ? db.prepare('SELECT * FROM messages WHERE instagram_profile_id = ? ORDER BY id DESC LIMIT 300').all(activeProfileId) : [];
  const nextMessage = activeProfileId ? db.prepare("SELECT * FROM messages WHERE instagram_profile_id = ? AND status = 'waiting' ORDER BY id ASC LIMIT 1").get(activeProfileId) || null : null;
  const state = db.prepare(`
    SELECT status, step, current_message_id AS currentMessageId, next_run_at AS nextRunAt
    FROM worker_state WHERE instagram_profile_id = ?
  `).get(activeProfileId);
  const count = status => activeProfileId ? db.prepare('SELECT COUNT(*) AS count FROM messages WHERE instagram_profile_id = ? AND status = ?').get(activeProfileId, status).count : 0;
  const sentToday = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE instagram_profile_id = ? AND status = 'success' AND date(sent_at) = date('now')
  `).get(activeProfileId).count;
  const events = db.prepare(`
    SELECT id, level, message, message_id AS messageId, created_at AS createdAt
    FROM event_logs WHERE instagram_profile_id = ? OR instagram_profile_id = ''
    ORDER BY id DESC LIMIT 100
  `).all(activeProfileId);
  const profileProbeRuns = db.prepare(`
    SELECT
      id, username, profile_url AS profileUrl, webhook_url AS webhookUrl, status,
      profile_json AS profileJson, n8n_status AS n8nStatus, n8n_response AS n8nResponse,
      screenshot_bytes AS screenshotBytes, error, created_at AS createdAt, finished_at AS finishedAt
    FROM profile_probe_runs ORDER BY id DESC LIMIT 30
  `).all().map(parseProfileProbeRun);

  return {
    identity,
    activeInstagramProfileId: activeProfileId,
    accounts,
    account,
    campaign,
    messages,
    nextMessage,
    workerState: { ...workerState(state?.status, state?.step), ...state },
    events,
    integrations: getIntegrationSettings(db, activeProfileId),
    profileProbeRuns,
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

export function getIntegrationSettings(db, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (instagramProfileId) ensureProfileIntegrationSettings(db, instagramProfileId);
  const row = db.prepare(`
    SELECT
      meta_app_id AS metaAppId,
      meta_app_secret AS metaAppSecret,
      instagram_account_id AS instagramAccountId,
      meta_access_token AS metaAccessToken,
      meta_verify_token AS metaVerifyToken,
      meta_callback_url AS metaCallbackUrl,
      meta_status AS metaStatus,
      apify_api_token AS apifyApiToken,
      apify_status AS apifyStatus,
      updated_at AS updatedAt
    FROM integration_settings WHERE instagram_profile_id = ?
  `).get(instagramProfileId);
  return row || {
    metaAppId: '',
    metaAppSecret: '',
    instagramAccountId: '',
    metaAccessToken: '',
    metaVerifyToken: '',
    metaCallbackUrl: '',
    metaStatus: 'not_configured',
    apifyApiToken: '',
    apifyStatus: 'not_configured',
    updatedAt: null
  };
}

export function getCampaign(db, instagramProfileId = getDefaultInstagramProfileId(db)) {
  if (!instagramProfileId) return null;
  return getProfileCampaign(db, instagramProfileId);
}

export function setWorkerState(db, instagramProfileId, status, step, currentMessageId = null, nextRunAt = null) {
  ensureProfileRows(db, instagramProfileId);
  db.prepare(`
    INSERT INTO worker_state (instagram_profile_id, status, step, current_message_id, next_run_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(instagram_profile_id) DO UPDATE SET
      status = excluded.status,
      step = excluded.step,
      current_message_id = excluded.current_message_id,
      next_run_at = excluded.next_run_at,
      updated_at = excluded.updated_at
  `).run(instagramProfileId, status, step, currentMessageId, nextRunAt, nowIso());
}

export function logEvent(db, instagramProfileId, level, message, messageId = null) {
  db.prepare(`
    INSERT INTO event_logs (instagram_profile_id, level, message, message_id, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(instagramProfileId || '', level, message, messageId, nowIso());
}

export function retryFailed(db, instagramProfileId = getDefaultInstagramProfileId(db)) {
  const result = db.prepare("UPDATE messages SET status = 'waiting', error = NULL, next_run_at = NULL WHERE instagram_profile_id = ? AND status = 'failed'").run(instagramProfileId);
  logEvent(db, instagramProfileId, 'info', `Ошибки возвращены в очередь: ${result.changes}`);
  return result.changes;
}

export function updateMessageStatus(db, id, status, error = null, instagramProfileId = getDefaultInstagramProfileId(db)) {
  const result = db.prepare('UPDATE messages SET status = ?, error = ?, next_run_at = NULL WHERE id = ? AND instagram_profile_id = ?').run(status, error, id, instagramProfileId);
  if (!result.changes) throw new Error('Сообщение не найдено');
  logEvent(db, instagramProfileId, 'info', messageStatusEvent(status), id);
}

export function deleteMessage(db, id, instagramProfileId = getDefaultInstagramProfileId(db)) {
  const result = db.prepare('DELETE FROM messages WHERE id = ? AND instagram_profile_id = ?').run(id, instagramProfileId);
  if (!result.changes) throw new Error('Сообщение не найдено');
  logEvent(db, instagramProfileId, 'warning', 'Сообщение удалено из очереди', id);
}

export function saveWebhookEvent(db, provider, payload) {
  db.prepare(`
    INSERT INTO webhook_events (provider, payload, created_at)
    VALUES (?, ?, ?)
  `).run(provider, JSON.stringify(payload), nowIso());
  logEvent(db, '', 'info', 'Получено новое событие по подключению');
}

export function createProfileProbeRun(db, input) {
  const instagramProfileId = stringValue(input.instagramProfileId ?? input.instagram_profile_id, '');
  const username = normalizeInstagramUsername(input.username || input.profileUrl || input.profile_url);
  if (!username) throw new Error('Укажите Instagram username или ссылку на профиль');
  const webhookUrl = stringValue(input.webhookUrl ?? input.webhook_url, '');
  if (!/^https?:\/\//i.test(webhookUrl)) throw new Error('Укажите корректный N8N webhook URL');
  const profileUrl = `https://www.instagram.com/${username}/`;
  const result = db.prepare(`
    INSERT INTO profile_probe_runs (username, profile_url, webhook_url, status, created_at)
    VALUES (?, ?, ?, 'running', ?)
  `).run(username, profileUrl, webhookUrl, nowIso());
  logEvent(db, input.instagramProfileId || input.instagram_profile_id || '', 'info', `Тест профиля @${username}: запуск`);
  return { id: Number(result.lastInsertRowid), instagramProfileId, username, profileUrl, webhookUrl };
}

export function finishProfileProbeRun(db, id, result) {
  const status = result.error ? 'failed' : 'success';
  db.prepare(`
    UPDATE profile_probe_runs
    SET status = ?, profile_json = ?, n8n_status = ?, n8n_response = ?,
        screenshot_bytes = ?, error = ?, finished_at = ?
    WHERE id = ?
  `).run(
    status,
    result.profile ? JSON.stringify(result.profile) : null,
    result.n8nStatus ?? null,
    result.n8nResponse ? limitedJson(result.n8nResponse, 20000) : null,
    result.screenshotBytes || 0,
    result.error || null,
    nowIso(),
    id
  );
  logEvent(db, result.instagramProfileId || '', status === 'success' ? 'success' : 'error', status === 'success' ? `Проверка профиля @${result.username} завершена` : `Проверка профиля @${result.username} не удалась`);
  return getProfileProbeRun(db, id);
}

function messageStatusEvent(status) {
  const labels = {
    waiting: 'Сообщение возвращено в очередь',
    skipped: 'Сообщение пропущено',
    failed: 'Сообщение не отправилось',
    success: 'Сообщение отправлено',
    processing: 'Сообщение отправляется',
    scheduled: 'Сообщение запланировано',
    cancelled: 'Сообщение отменено'
  };
  return labels[status] || 'Статус сообщения обновлен';
}

export function getProfileProbeRun(db, id) {
  const row = db.prepare(`
    SELECT
      id, username, profile_url AS profileUrl, webhook_url AS webhookUrl, status,
      profile_json AS profileJson, n8n_status AS n8nStatus, n8n_response AS n8nResponse,
      screenshot_bytes AS screenshotBytes, error, created_at AS createdAt, finished_at AS finishedAt
    FROM profile_probe_runs WHERE id = ?
  `).get(id);
  return row ? parseProfileProbeRun(row) : null;
}

export function normalizeInstagramUsername(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const withoutUrl = text
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
  return /^[A-Za-z0-9._]{1,30}$/.test(withoutUrl) ? withoutUrl : '';
}

function parseProfileProbeRun(row) {
  return {
    ...row,
    profile: parseJson(row.profileJson),
    n8nResponseParsed: parseJson(row.n8nResponse)
  };
}

function parseJson(value) {
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
}

function limitedJson(value, maxLength) {
  const text = JSON.stringify(value);
  if (text.length <= maxLength) return text;
  return JSON.stringify({ truncated: true, originalLength: text.length, preview: text.slice(0, maxLength) });
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  const body = parseJson(text) || text;
  if (!response.ok) {
    throw new Error('Сервис сбора базы временно не смог обработать заявку');
  }
  return { status: response.status, body };
}
