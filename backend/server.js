import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { initDatabase } from './storage.js';
import { importLegacyTauriState } from './legacyState.js';
import {
  checkIntegration, createCommenterBase, createDefaultCampaign, createInstagramProfile, createProfileProbeRun, deleteMessage,
  ensureIntegrationSettings, finishProfileProbeRun, getDashboard, getIntegrationSettings,
  importRows, logEvent, retryFailed, saveCampaign, saveIntegrationSettings, saveWebhookEvent,
  setWorkerState, updateMessageStatus, upsertAccount
} from './services.js';
import { deleteFirstMessage, listFirstMessages, saveFirstMessage } from './firstMessages.js';
import {
  createMailing, getMailing, listMailingRecipients, listMailings, setMailingStatus
} from './mailings.js';
import { reviewMailingRecipient } from './mailingReview.js';
import { listBaseCommenters, listCommenterBases } from './postgresBases.js';
import { createManualBase } from './postgresManualBases.js';
import { detectInstagramAccount, openInstagramLogin, runQueue } from '../automation/instagramWorker.js';
import { runMailingDryRun } from '../automation/mailingDryRunWorker.js';
import { isRealSendEnabled, runMailingSend } from '../automation/mailingSendWorker.js';
import { runProfileProbe } from '../automation/profileProbeWorker.js';

const PORT = Number(process.env.PORT || 8731);
const appRoot = process.cwd();
const dbPath = join(appRoot, 'storage', 'agent.sqlite');
const db = initDatabase(dbPath);
let profileProbeRunning = false;
const workerRunningByProfile = new Set();
const workerControls = new Map();
const mailingRunningById = new Set();
const mailingRunningByProfile = new Set();
const mailingControls = new Map();

importLegacyTauriState(db, dbPath);
createDefaultCampaign(db);
ensureIntegrationSettings(db, `http://127.0.0.1:${PORT}/webhooks/meta`);

function requestedProfileId(url, body = {}) {
  return String(body.instagramProfileId || body.instagram_profile_id || url.searchParams.get('instagramProfileId') || url.searchParams.get('instagram_profile_id') || '').trim();
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Некорректный JSON в запросе');
  }
}

function send(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  response.end(JSON.stringify(data));
}

function sendText(response, status, text) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  response.end(text);
}

async function route(request, response) {
  if (request.method === 'OPTIONS') return send(response, 200, { ok: true });

  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === 'GET' && url.pathname === '/dashboard') {
    return send(response, 200, getDashboard(db, requestedProfileId(url)));
  }

  if (request.method === 'POST' && url.pathname === '/campaigns') {
    const body = await readBody(request);
    return send(response, 200, { ok: true, campaign: saveCampaign(db, body, requestedProfileId(url, body)) });
  }

  if (request.method === 'POST' && url.pathname === '/integrations') {
    const body = await readBody(request);
    const callbackUrl = `http://${request.headers.host}/webhooks/meta`;
    return send(response, 200, { ok: true, integrations: saveIntegrationSettings(db, body, callbackUrl, requestedProfileId(url, body)) });
  }

  if (request.method === 'POST' && url.pathname === '/integrations/check') {
    const body = await readBody(request);
    return send(response, 200, checkIntegration(db, body.provider, requestedProfileId(url, body)));
  }

  if (request.method === 'GET' && url.pathname === '/webhooks/meta') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const settings = getIntegrationSettings(db, requestedProfileId(url));
    if (mode === 'subscribe' && token && token === settings.metaVerifyToken) {
      logEvent(db, requestedProfileId(url), 'success', 'Meta Webhook подтвержден');
      return sendText(response, 200, challenge || '');
    }
    logEvent(db, requestedProfileId(url), 'warning', 'Meta Webhook: ошибка проверки Verify Token');
    return sendText(response, 403, 'Verify token mismatch');
  }

  if (request.method === 'POST' && url.pathname === '/webhooks/meta') {
    const body = await readBody(request);
    saveWebhookEvent(db, 'meta', body);
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/import-rows') {
    const body = await readBody(request);
    return send(response, 200, { imported: importRows(db, body.rows || [], requestedProfileId(url, body)) });
  }

  if (request.method === 'GET' && url.pathname === '/first-messages') {
    return send(response, 200, { firstMessages: listFirstMessages(db, requestedProfileId(url)) });
  }

  if (request.method === 'POST' && url.pathname === '/first-messages') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const message = await saveFirstMessage(db, body, instagramProfileId);
    logEvent(db, instagramProfileId, 'success', `Первое сообщение "${message.name}" сохранено`);
    return send(response, 200, { ok: true, message });
  }

  if (request.method === 'POST' && url.pathname === '/first-messages/delete') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    await deleteFirstMessage(db, body.id, instagramProfileId);
    logEvent(db, instagramProfileId, 'warning', 'Первое сообщение удалено');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/bases/commenters') {
    const body = await readBody(request);
    return send(response, 200, await createCommenterBase(db, body, requestedProfileId(url, body)));
  }

  if (request.method === 'POST' && url.pathname === '/bases/manual-import') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const base = await createManualBase(db, instagramProfileId, body);
    logEvent(db, instagramProfileId, 'success', `Своя база "${base.name}" загружена: ${base.collected} ников`);
    return send(response, 200, { ok: true, base });
  }

  if (request.method === 'GET' && url.pathname === '/mailings') {
    return send(response, 200, {
      mailings: listMailings(db, requestedProfileId(url)),
      realSendEnabled: isRealSendEnabled()
    });
  }

  if (request.method === 'GET' && url.pathname.startsWith('/mailings/') && url.pathname.endsWith('/recipients')) {
    const mailingId = decodeURIComponent(url.pathname.slice('/mailings/'.length, -'/recipients'.length));
    return send(response, 200, { recipients: listMailingRecipients(db, requestedProfileId(url), mailingId) });
  }

  if (request.method === 'POST' && url.pathname === '/mailings/start') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    assertMailingProfileIdle(instagramProfileId);
    const mailing = await createMailing(db, body, instagramProfileId);
    startMailingDryRun(instagramProfileId, mailing.id);
    return send(response, 200, { ok: true, mailing: getMailing(db, instagramProfileId, mailing.id) });
  }

  if (request.method === 'POST' && url.pathname === '/mailings/review') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    return send(response, 200, reviewMailingRecipient(db, instagramProfileId, body));
  }

  if (request.method === 'POST' && url.pathname === '/mailings/send') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const mailingId = String(body.mailingId || body.mailing_id || '').trim();
    if (!mailingId) return send(response, 400, { error: 'Рассылка не выбрана' });
    if (!isRealSendEnabled()) return send(response, 409, { error: 'Реальная отправка отключена безопасным флагом' });
    startMailingSender(instagramProfileId, mailingId);
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/mailings/run') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const mailingId = String(body.mailingId || body.mailing_id || '').trim();
    if (!mailingId) return send(response, 400, { error: 'Рассылка не выбрана' });
    startMailingDryRun(instagramProfileId, mailingId);
    return send(response, 200, { ok: true, mailing: getMailing(db, instagramProfileId, mailingId) });
  }

  if (request.method === 'POST' && url.pathname === '/mailings/pause') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const mailingId = String(body.mailingId || body.mailing_id || '').trim();
    if (!mailingId) return send(response, 400, { error: 'Рассылка не выбрана' });
    const control = mailingControls.get(mailingId);
    if (control) control.pause = true;
    setMailingStatus(db, instagramProfileId, mailingId, 'paused');
    logEvent(db, instagramProfileId, 'info', 'Пауза рассылки запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/mailings/stop') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    const mailingId = String(body.mailingId || body.mailing_id || '').trim();
    if (!mailingId) return send(response, 400, { error: 'Рассылка не выбрана' });
    const control = mailingControls.get(mailingId);
    if (control) control.stop = true;
    setMailingStatus(db, instagramProfileId, mailingId, 'stopped');
    logEvent(db, instagramProfileId, 'warning', 'Остановка рассылки запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'GET' && url.pathname === '/bases/commenters') {
    return send(response, 200, { bases: await listCommenterBases(db, requestedProfileId(url)) });
  }

  if (request.method === 'GET' && url.pathname.startsWith('/bases/commenters/')) {
    const baseId = decodeURIComponent(url.pathname.slice('/bases/commenters/'.length));
    return send(response, 200, { commenters: await listBaseCommenters(db, requestedProfileId(url), baseId) });
  }

  if (request.method === 'POST' && url.pathname === '/profile-probe/run') {
    if (profileProbeRunning) return send(response, 409, { error: 'Тест профиля уже запущен' });
    const body = await readBody(request);
    const identity = db.prepare('SELECT workspace_id AS workspaceId FROM app_identity WHERE id = 1').get();
    const instagramProfileId = requestedProfileId(url, body);
    const account = db.prepare(`
      SELECT instagram_profile_id AS instagramProfileId, connected, profile_dir AS profileDir
      FROM accounts WHERE instagram_profile_id = ?
    `).get(instagramProfileId);
    if (!account?.connected) return send(response, 400, { error: 'Сначала подтвердите Instagram аккаунт в настройках' });

    const probe = createProfileProbeRun(db, { ...body, instagramProfileId });
    profileProbeRunning = true;
    try {
      const result = await runProfileProbe({ appRoot, identity, account, ...probe });
      return send(response, 200, { ok: true, run: finishProfileProbeRun(db, probe.id, result) });
    } catch (error) {
      return send(response, 500, { error: error.message, run: finishProfileProbeRun(db, probe.id, { username: probe.username, error: error.message }) });
    } finally {
      profileProbeRunning = false;
    }
  }

  if (request.method === 'POST' && url.pathname === '/accounts/create') {
    const account = createInstagramProfile(db, appRoot);
    await openInstagramLogin(appRoot, account.profileDir);
    return send(response, 200, { ok: true, account });
  }

  if (request.method === 'POST' && url.pathname === '/account/connect') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    if (!instagramProfileId) return send(response, 400, { error: 'Instagram профиль не выбран' });
    const existing = db.prepare('SELECT instagram_profile_id AS instagramProfileId, username, profile_dir AS profileDir, connected FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
    if (!existing) return send(response, 404, { error: 'Instagram профиль не найден' });
    const account = await openInstagramLogin(appRoot, existing?.profileDir);
    const savedAccount = {
      ...account,
      instagramProfileId,
      username: existing?.username || account.username,
      connected: Boolean(existing?.connected) || account.connected
    };
    return send(response, 200, upsertAccount(db, savedAccount));
  }

  if (request.method === 'POST' && url.pathname === '/account/detect') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    if (!instagramProfileId) return send(response, 400, { error: 'Instagram профиль не выбран' });
    const existing = db.prepare('SELECT instagram_profile_id AS instagramProfileId, username, profile_dir AS profileDir, connected FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
    if (!existing) return send(response, 404, { error: 'Instagram профиль не найден' });
    const detected = await detectInstagramAccount(appRoot, existing.profileDir);
    const account = upsertAccount(db, {
      ...existing,
      username: detected.username || existing.username,
      connected: detected.connected,
      profileDir: existing.profileDir
    });
    return send(response, 200, { ok: true, account });
  }

  if (request.method === 'POST' && url.pathname === '/account/confirm') {
    const body = await readBody(request);
    const username = String(body.username || '').replace(/^@/, '').trim();
    if (!username) return send(response, 400, { error: 'Укажите Instagram username' });
    const instagramProfileId = requestedProfileId(url, body);
    const existing = instagramProfileId
      ? db.prepare('SELECT profile_dir AS profileDir FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId)
      : null;
    upsertAccount(db, {
      instagramProfileId,
      username,
      profileDir: existing?.profileDir || `${appRoot}/profiles/${instagramProfileId || username}`,
      connected: true
    });
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/start') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    if (!instagramProfileId) return send(response, 400, { error: 'Instagram профиль не выбран' });
    if (workerRunningByProfile.has(instagramProfileId)) return send(response, 409, { error: 'Отправка уже запущена' });
    workerRunningByProfile.add(instagramProfileId);
    const control = { pause: false, stop: false };
    workerControls.set(instagramProfileId, control);
    setWorkerState(db, instagramProfileId, 'running', 'Запуск очереди');
    logEvent(db, instagramProfileId, 'info', 'Очередь запущена');
    runQueue(db, appRoot, instagramProfileId, control)
      .catch(error => {
        setWorkerState(db, instagramProfileId, 'error', error.message);
        logEvent(db, instagramProfileId, 'error', error.message);
      })
      .finally(() => {
        workerRunningByProfile.delete(instagramProfileId);
        workerControls.delete(instagramProfileId);
      });
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/pause') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    if (!instagramProfileId) return send(response, 400, { error: 'Instagram профиль не выбран' });
    const control = workerControls.get(instagramProfileId);
    if (control) control.pause = true;
    setWorkerState(db, instagramProfileId, 'paused', 'Пауза после текущего шага');
    logEvent(db, instagramProfileId, 'info', 'Пауза запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/stop') {
    const body = await readBody(request);
    const instagramProfileId = requestedProfileId(url, body);
    if (!instagramProfileId) return send(response, 400, { error: 'Instagram профиль не выбран' });
    const control = workerControls.get(instagramProfileId);
    if (control) control.stop = true;
    setWorkerState(db, instagramProfileId, 'stopping', 'Остановка после текущего шага');
    logEvent(db, instagramProfileId, 'warning', 'Остановка запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/retry-failed') {
    const body = await readBody(request);
    return send(response, 200, { changed: retryFailed(db, requestedProfileId(url, body)) });
  }

  if (request.method === 'POST' && url.pathname === '/messages/retry') {
    const body = await readBody(request);
    updateMessageStatus(db, body.id, 'waiting', null, requestedProfileId(url, body));
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/skip') {
    const body = await readBody(request);
    updateMessageStatus(db, body.id, 'skipped', 'Пропущено вручную', requestedProfileId(url, body));
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/delete') {
    const body = await readBody(request);
    deleteMessage(db, body.id, requestedProfileId(url, body));
    return send(response, 200, { ok: true });
  }

  if (request.method === 'GET' && url.pathname === '/') {
    const readme = await readFile(join(appRoot, 'README.md'), 'utf8');
    return send(response, 200, { ok: true, readme });
  }

  return send(response, 404, { error: 'Маршрут не найден' });
}

http.createServer((request, response) => {
  route(request, response).catch(error => {
    console.error(error);
    send(response, 500, { error: error.message });
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Instagram Agent API: http://127.0.0.1:${PORT}`);
});

function startMailingDryRun(instagramProfileId, mailingId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  if (mailingRunningById.has(mailingId)) throw new Error('Рассылка уже запущена');
  assertMailingProfileIdle(instagramProfileId);
  const control = { pause: false, stop: false };
  mailingRunningById.add(mailingId);
  mailingRunningByProfile.add(instagramProfileId);
  mailingControls.set(mailingId, control);
  runMailingDryRun(db, appRoot, instagramProfileId, mailingId, control)
    .catch(error => {
      setMailingStatus(db, instagramProfileId, mailingId, 'failed', error.message);
      logEvent(db, instagramProfileId, 'error', error.message);
    })
    .finally(() => {
      mailingRunningById.delete(mailingId);
      mailingRunningByProfile.delete(instagramProfileId);
      mailingControls.delete(mailingId);
    });
}

function startMailingSender(instagramProfileId, mailingId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  if (mailingRunningById.has(mailingId)) throw new Error('Рассылка уже запущена');
  assertMailingProfileIdle(instagramProfileId);
  const control = { pause: false, stop: false };
  mailingRunningById.add(mailingId);
  mailingRunningByProfile.add(instagramProfileId);
  mailingControls.set(mailingId, control);
  runMailingSend(db, appRoot, instagramProfileId, mailingId, control)
    .catch(error => {
      setMailingStatus(db, instagramProfileId, mailingId, 'failed', error.message);
      logEvent(db, instagramProfileId, 'error', error.message);
    })
    .finally(() => {
      mailingRunningById.delete(mailingId);
      mailingRunningByProfile.delete(instagramProfileId);
      mailingControls.delete(mailingId);
    });
}

function assertMailingProfileIdle(instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  if (mailingRunningByProfile.has(instagramProfileId)) {
    throw new Error('Для этого Instagram аккаунта уже выполняется другая рассылка');
  }
}
