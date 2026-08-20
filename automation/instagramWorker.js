import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { logEvent, nowIso, setWorkerState } from '../backend/services.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let loginContext = null;

function defaultProfileDir(appRoot) {
  return join(appRoot, 'profiles', 'user_instagram_1');
}

export async function openChromeContext(appRoot, savedProfileDir = '') {
  const dir = savedProfileDir || defaultProfileDir(appRoot);
  mkdirSync(dir, { recursive: true });
  return chromium.launchPersistentContext(dir, {
    channel: 'chrome',
    headless: false,
    viewport: { width: 1280, height: 860 }
  });
}

export async function openInstagramLogin(appRoot, savedProfileDir = '') {
  if (loginContext) {
    await loginContext.close().catch(() => {});
    loginContext = null;
  }
  loginContext = await openChromeContext(appRoot, savedProfileDir);
  const page = loginContext.pages()[0] || await loginContext.newPage();
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
  return {
    username: 'unknown',
    profileDir: savedProfileDir || defaultProfileDir(appRoot),
    connected: false
  };
}

export async function detectInstagramAccount(appRoot, savedProfileDir = '') {
  const context = await openChromeContext(appRoot, savedProfileDir);
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const username = await detectUsername(page);
    return {
      username: username || '',
      profileDir: savedProfileDir || defaultProfileDir(appRoot),
      connected: Boolean(username)
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function connectInstagramAccount(appRoot) {
  const context = await openChromeContext(appRoot);
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/instagram\.com\/(?!accounts\/login)/, { timeout: 180000 }).catch(() => {});
  const username = await detectUsername(page);
  await context.close();
  return {
    username: username || 'unknown',
    profileDir: defaultProfileDir(appRoot),
    connected: Boolean(username)
  };
}

async function detectUsername(page) {
  await page.goto('https://www.instagram.com/accounts/edit/', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const input = page.locator('input[name="username"]').first();
  if (await input.count()) {
    const value = await input.inputValue().catch(() => '');
    if (value) return value;
  }
  return '';
}

export async function runQueue(db, appRoot, instagramProfileId, control = {}) {
  setWorkerState(db, instagramProfileId, 'idle', 'Реальная отправка отключена. Используйте безопасный запуск рассылки');
  logEvent(db, instagramProfileId, 'warning', 'Реальная отправка сообщений отключена');
  return;

  if (loginContext) {
    await loginContext.close().catch(() => {});
    loginContext = null;
  }

  const account = db.prepare('SELECT connected, profile_dir AS profileDir FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (!account?.connected) throw new Error('Сначала подключите Instagram аккаунт');

  const campaign = db.prepare('SELECT * FROM campaigns WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (!isInsideSchedule(campaign.schedule_start, campaign.schedule_end)) {
    setWorkerState(db, instagramProfileId, 'idle', 'Сейчас вне рабочего времени');
    return;
  }
  db.prepare('UPDATE campaigns SET last_run_at = ? WHERE instagram_profile_id = ?').run(new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), instagramProfileId);

  const sentToday = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE instagram_profile_id = ? AND status = 'success' AND date(sent_at) = date('now')
  `).get(instagramProfileId).count;
  const available = Math.max(0, campaign.daily_limit - sentToday);
  if (!available) {
    setWorkerState(db, instagramProfileId, 'idle', 'Дневной лимит исчерпан');
    return;
  }

  const tasks = db.prepare(`
    SELECT * FROM messages
    WHERE instagram_profile_id = ? AND status = 'waiting'
    ORDER BY id ASC
    LIMIT ?
  `).all(instagramProfileId, available);
  if (!tasks.length) {
    setWorkerState(db, instagramProfileId, 'idle', 'В очереди нет сообщений');
    return;
  }

  const context = await openChromeContext(appRoot, account.profileDir);
  try {
    const page = context.pages()[0] || await context.newPage();
    for (const task of tasks) {
      if (control.stop || control.pause) break;
      if (!isInsideSchedule(campaign.schedule_start, campaign.schedule_end)) {
        setWorkerState(db, instagramProfileId, 'idle', 'Рабочее время закончилось');
        break;
      }
      setWorkerState(db, instagramProfileId, 'running', `Отправка @${task.instagram_username}`, task.id);
      await sendOne(db, page, task, instagramProfileId);
      if (control.stop || control.pause) break;
      const delaySeconds = Math.round(randomMinutes(campaign.min_interval_minutes, campaign.max_interval_minutes) * 60);
      const nextRunAt = String(Math.floor(Date.now() / 1000) + delaySeconds);
      setWorkerState(db, instagramProfileId, 'waiting', 'Ожидание следующего интервала', null, nextRunAt);
      await sleepInterruptibly(delaySeconds, control);
    }
  } finally {
    await context.close();
  }
  setWorkerState(db, instagramProfileId, control.pause ? 'paused' : 'idle', control.pause ? 'Пауза' : 'Остановлен');
}

async function sendOne(db, page, task, instagramProfileId) {
  db.prepare("UPDATE messages SET status = 'processing', error = NULL WHERE id = ? AND instagram_profile_id = ?").run(task.id, instagramProfileId);
  try {
    await page.goto(task.profile_url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const messageButton = page.getByRole('button', { name: /message|сообщение|написать/i }).first();
    if (!(await messageButton.count())) throw new Error('Кнопка сообщения отсутствует');
    await messageButton.click({ timeout: 15000 });

    const textbox = page.getByRole('textbox').last();
    if (!(await textbox.count())) throw new Error('Поле ввода сообщения отсутствует');
    await textbox.fill(task.message_text);
    await page.keyboard.press('Enter');

    db.prepare("UPDATE messages SET status = 'success', sent_at = ?, error = NULL WHERE id = ? AND instagram_profile_id = ?").run(nowIso(), task.id, instagramProfileId);
    logEvent(db, instagramProfileId, 'success', `@${task.instagram_username} отправлено`, task.id);
  } catch (error) {
    db.prepare("UPDATE messages SET status = 'failed', error = ? WHERE id = ? AND instagram_profile_id = ?").run(error.message, task.id, instagramProfileId);
    logEvent(db, instagramProfileId, 'error', `@${task.instagram_username} ошибка: ${error.message}`, task.id);
  }
}

function randomMinutes(min, max) {
  const low = Math.max(1, Number(min) || 1);
  const high = Math.max(low, Number(max) || low);
  return low + Math.random() * (high - low);
}

function isInsideSchedule(start, end) {
  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  const [startHour, startMinute] = start.split(':').map(Number);
  const [endHour, endMinute] = end.split(':').map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  if (startMinutes <= endMinutes) return current >= startMinutes && current <= endMinutes;
  return current >= startMinutes || current <= endMinutes;
}

async function sleepInterruptibly(seconds, control) {
  for (let index = 0; index < seconds; index += 1) {
    if (control.stop || control.pause) return;
    await sleep(1000);
  }
}
