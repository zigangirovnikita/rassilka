import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { logEvent, nowIso } from './services.js';
import { makeInstagramProfileId } from './identity.js';

const TAURI_STATE_PATH = join(
  homedir(),
  'Library',
  'Application Support',
  'ru.local.instagram-agent',
  'storage',
  'agent.sqlite'
);

export function importLegacyTauriState(db, localDbPath) {
  if (!existsSync(TAURI_STATE_PATH)) return;
  if (resolve(TAURI_STATE_PATH) === resolve(localDbPath)) return;

  const legacy = new DatabaseSync(TAURI_STATE_PATH, { readOnly: true });
  try {
    importAccount(db, legacy);
    importCampaign(db, legacy);
  } finally {
    legacy.close();
  }
}

function importAccount(db, legacy) {
  const current = db.prepare('SELECT id FROM accounts LIMIT 1').get();
  if (current) return;

  const account = legacy.prepare(`
    SELECT username, profile_dir, connected
    FROM accounts
    WHERE id = 1 AND connected = 1 AND COALESCE(profile_dir, '') != ''
  `).get();
  if (!account) return;

  db.prepare(`
    INSERT INTO accounts (instagram_profile_id, username, profile_dir, connected, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(makeInstagramProfileId(account.username || account.profile_dir), account.username, account.profile_dir, account.connected ? 1 : 0, nowIso());
  logEvent(db, '', 'info', `Подхвачен Instagram аккаунт @${account.username} из Tauri-профиля`);
}

function importCampaign(db, legacy) {
  const instagramProfileId = db.prepare('SELECT instagram_profile_id AS instagramProfileId FROM accounts ORDER BY id LIMIT 1').get()?.instagramProfileId;
  if (!instagramProfileId) return;
  const current = db.prepare('SELECT id FROM campaigns WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (current) return;

  const campaign = legacy.prepare(`
    SELECT name, daily_limit, min_interval_minutes, max_interval_minutes,
           schedule_start, schedule_end, last_run_at
    FROM campaigns
    WHERE id = 1
  `).get();
  if (!campaign) return;

  db.prepare(`
    INSERT INTO campaigns
      (instagram_profile_id, name, daily_limit, min_interval_minutes, max_interval_minutes, schedule_start, schedule_end, last_run_at)
    VALUES
      (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    instagramProfileId,
    campaign.name,
    campaign.daily_limit,
    campaign.min_interval_minutes,
    campaign.max_interval_minutes,
    campaign.schedule_start,
    campaign.schedule_end,
    campaign.last_run_at
  );
}
