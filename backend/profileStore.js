import { join } from 'node:path';
import { makeInstagramProfileId } from './identity.js';

const DEFAULT_CAMPAIGN = {
  name: 'Первая рассылка',
  dailyLimit: 100,
  hourlyLimit: 20,
  minIntervalMinutes: 1,
  maxIntervalMinutes: 10,
  scheduleStart: '08:00',
  scheduleEnd: '22:00'
};

export function profileDirFor(appRoot, instagramProfileId) {
  return join(appRoot, 'profiles', instagramProfileId || 'igp_local_default');
}

export function listAccounts(db) {
  return db.prepare(`
    SELECT instagram_profile_id AS instagramProfileId, username, profile_dir AS profileDir, connected, updated_at AS updatedAt
    FROM accounts ORDER BY id ASC
  `).all().map(account => ({ ...account, connected: Boolean(account.connected) }));
}

export function getDefaultInstagramProfileId(db) {
  return db.prepare('SELECT instagram_profile_id AS instagramProfileId FROM accounts ORDER BY id ASC LIMIT 1').get()?.instagramProfileId || '';
}

export function getAccount(db, instagramProfileId) {
  if (!instagramProfileId) return null;
  const account = db.prepare(`
    SELECT instagram_profile_id AS instagramProfileId, username, profile_dir AS profileDir, connected
    FROM accounts WHERE instagram_profile_id = ?
  `).get(instagramProfileId);
  return account ? { ...account, connected: Boolean(account.connected) } : null;
}

export function createLocalAccount(db, appRoot) {
  const instagramProfileId = makeInstagramProfileId(`local:${Date.now()}:${Math.random()}`);
  const account = {
    instagramProfileId,
    username: `account_${listAccounts(db).length + 1}`,
    profileDir: profileDirFor(appRoot, instagramProfileId),
    connected: false
  };
  upsertAccount(db, account);
  ensureProfileRows(db, instagramProfileId);
  return getAccount(db, instagramProfileId);
}

export function upsertAccount(db, account) {
  const instagramProfileId = account.instagramProfileId || makeInstagramProfileId(account.username || account.profileDir);
  db.prepare(`
    INSERT INTO accounts (instagram_profile_id, username, profile_dir, connected, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(instagram_profile_id) DO UPDATE SET
      username = excluded.username,
      profile_dir = excluded.profile_dir,
      connected = excluded.connected,
      updated_at = excluded.updated_at
  `).run(instagramProfileId, account.username, account.profileDir, account.connected ? 1 : 0, nowIso());
  ensureProfileRows(db, instagramProfileId);
  return getAccount(db, instagramProfileId);
}

export function ensureProfileRows(db, instagramProfileId, callbackUrl = '') {
  ensureCampaign(db, instagramProfileId);
  ensureWorkerState(db, instagramProfileId);
  ensureIntegrationSettings(db, instagramProfileId, callbackUrl);
}

export function ensureCampaign(db, instagramProfileId) {
  if (!instagramProfileId) return null;
  db.prepare(`
    INSERT OR IGNORE INTO campaigns
      (instagram_profile_id, name, daily_limit, hourly_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    instagramProfileId,
    DEFAULT_CAMPAIGN.name,
    DEFAULT_CAMPAIGN.dailyLimit,
    DEFAULT_CAMPAIGN.hourlyLimit,
    DEFAULT_CAMPAIGN.minIntervalMinutes,
    DEFAULT_CAMPAIGN.maxIntervalMinutes,
    DEFAULT_CAMPAIGN.scheduleStart,
    DEFAULT_CAMPAIGN.scheduleEnd
  );
  return getCampaign(db, instagramProfileId);
}

export function getCampaign(db, instagramProfileId) {
  return db.prepare(`
    SELECT name, daily_limit, hourly_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end, last_run_at
    FROM campaigns WHERE instagram_profile_id = ?
  `).get(instagramProfileId);
}

export function ensureWorkerState(db, instagramProfileId) {
  if (!instagramProfileId) return;
  db.prepare(`
    INSERT OR IGNORE INTO worker_state (instagram_profile_id, status, step, updated_at)
    VALUES (?, 'idle', 'Ожидает запуска', ?)
  `).run(instagramProfileId, nowIso());
}

export function ensureIntegrationSettings(db, instagramProfileId, callbackUrl = '') {
  if (!instagramProfileId) return;
  db.prepare(`
    INSERT OR IGNORE INTO integration_settings
      (instagram_profile_id, meta_verify_token, meta_callback_url, updated_at)
    VALUES (?, ?, ?, ?)
  `).run(instagramProfileId, `rassilka_${Math.random().toString(36).slice(2, 10)}`, callbackUrl, nowIso());
  if (callbackUrl) {
    db.prepare(`
      UPDATE integration_settings
      SET meta_callback_url = CASE WHEN meta_callback_url = '' THEN ? ELSE meta_callback_url END,
          updated_at = ?
      WHERE instagram_profile_id = ?
    `).run(callbackUrl, nowIso(), instagramProfileId);
  }
}

function nowIso() {
  return new Date().toISOString();
}
