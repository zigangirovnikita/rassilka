import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { initDatabase } from './storage.js';
import {
  createDefaultCampaign, deleteMessage, getDashboard, importRows, logEvent, retryFailed,
  saveCampaign, setWorkerState, updateMessageStatus, upsertAccount
} from './services.js';
import { openInstagramLogin, runQueue } from '../automation/instagramWorker.js';

const PORT = Number(process.env.PORT || 8731);
const appRoot = process.cwd();
const db = initDatabase(join(appRoot, 'storage', 'agent.sqlite'));
let workerRunning = false;
const workerControl = { pause: false, stop: false };

createDefaultCampaign(db);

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

async function route(request, response) {
  if (request.method === 'OPTIONS') return send(response, 200, { ok: true });

  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === 'GET' && url.pathname === '/dashboard') {
    return send(response, 200, getDashboard(db));
  }

  if (request.method === 'POST' && url.pathname === '/campaigns') {
    const body = await readBody(request);
    return send(response, 200, { ok: true, campaign: saveCampaign(db, body) });
  }

  if (request.method === 'POST' && url.pathname === '/messages/import-rows') {
    const body = await readBody(request);
    return send(response, 200, { imported: importRows(db, body.rows || []) });
  }

  if (request.method === 'POST' && url.pathname === '/account/connect') {
    const account = await openInstagramLogin(appRoot);
    const existing = db.prepare('SELECT username, connected FROM accounts WHERE id = 1').get();
    const savedAccount = {
      ...account,
      username: existing?.username || account.username,
      connected: Boolean(existing?.connected) || account.connected
    };
    upsertAccount(db, savedAccount);
    return send(response, 200, savedAccount);
  }

  if (request.method === 'POST' && url.pathname === '/account/confirm') {
    const body = await readBody(request);
    const username = String(body.username || '').replace(/^@/, '').trim();
    if (!username) return send(response, 400, { error: 'Укажите Instagram username' });
    upsertAccount(db, {
      username,
      profileDir: `${appRoot}/profiles/user_instagram_1`,
      connected: true
    });
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/start') {
    if (workerRunning) return send(response, 409, { error: 'Отправка уже запущена' });
    workerRunning = true;
    workerControl.pause = false;
    workerControl.stop = false;
    setWorkerState(db, 'running', 'Запуск очереди');
    logEvent(db, 'info', 'Очередь запущена');
    runQueue(db, appRoot, workerControl)
      .catch(error => {
        setWorkerState(db, 'error', error.message);
        logEvent(db, 'error', error.message);
      })
      .finally(() => {
        workerRunning = false;
      });
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/pause') {
    workerControl.pause = true;
    setWorkerState(db, 'paused', 'Пауза после текущего шага');
    logEvent(db, 'info', 'Пауза запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/worker/stop') {
    workerControl.stop = true;
    setWorkerState(db, 'stopping', 'Остановка после текущего шага');
    logEvent(db, 'warning', 'Остановка запрошена');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/retry-failed') {
    return send(response, 200, { changed: retryFailed(db) });
  }

  if (request.method === 'POST' && url.pathname === '/messages/retry') {
    const body = await readBody(request);
    updateMessageStatus(db, body.id, 'waiting');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/skip') {
    const body = await readBody(request);
    updateMessageStatus(db, body.id, 'skipped', 'Пропущено вручную');
    return send(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/messages/delete') {
    const body = await readBody(request);
    deleteMessage(db, body.id);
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
