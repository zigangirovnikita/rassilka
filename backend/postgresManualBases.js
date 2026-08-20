import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { getAppIdentity } from './identity.js';

const { Pool } = pg;
const DEFAULT_ENV_PATH = '/root/rassilka_manual_bases.env';
const LOCAL_ENV_PATH = 'storage/rassilka_manual_bases.env';
const PROJECT_ENV_PATH = '.env';
const MAX_USERNAMES = 100_000;
let pool = null;

export async function createManualBase(db, instagramProfileId, input) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const account = db.prepare('SELECT 1 FROM accounts WHERE instagram_profile_id = ?').get(instagramProfileId);
  if (!account) throw new Error('Instagram профиль не найден');
  const baseName = String(input.name || input.baseName || input.base_name || '').trim();
  if (!baseName) throw new Error('Введите название базы');
  if (baseName.length > 160) throw new Error('Название базы слишком длинное');
  const usernames = normalizeUsernames(input.usernames);
  if (!usernames.length) throw new Error('В файле нет корректных Instagram-ников');
  if (usernames.length > MAX_USERNAMES) throw new Error(`За один раз можно загрузить не больше ${MAX_USERNAMES} ников`);

  const workspaceId = getAppIdentity(db).workspaceId;
  const baseId = `base_${randomUUID()}`;
  const parseRunId = `manual_${randomUUID()}`;
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      INSERT INTO komentatory.bazy
        (base_id, workspace_id, instagram_profile_id, base_name, source_url, source_type,
         status, collected_count, created_at, updated_at)
      VALUES ($1, $2, $3, $4, NULL, 'manual', 'ready', $5, now(), now())
    `, [baseId, workspaceId, instagramProfileId, baseName, usernames.length]);
    const inserted = await client.query(`
      INSERT INTO komentatory.vse_komentatory
        (workspace_id, instagram_profile_id, base_id, parse_run_id, source_type,
         comment_id, commenter_username, commenter_profile_url,
         contact_status, send_status, reply_status, lead_status, payment_status,
         created_at, updated_at)
      SELECT $1, $2, $3, $4, 'manual',
             'manual:' || $3 || ':' || username,
             username,
             'https://www.instagram.com/' || username || '/',
             'new', 'not_queued', 'no_reply', 'none', 'none', now(), now()
      FROM unnest($5::text[]) AS username
      ON CONFLICT (workspace_id, instagram_profile_id, base_id, commenter_username)
      WHERE commenter_username IS NOT NULL
      DO NOTHING
      RETURNING id
    `, [workspaceId, instagramProfileId, baseId, parseRunId, usernames]);
    await client.query(`
      UPDATE komentatory.bazy
      SET collected_count = $2, updated_at = now()
      WHERE base_id = $1
    `, [baseId, inserted.rowCount]);
    await client.query('COMMIT');
    return {
      id: baseId,
      name: baseName,
      author: 'Своя база',
      reelUrl: '',
      sourceType: 'manual',
      status: 'ready',
      collected: inserted.rowCount,
      parseRunId
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function normalizeUsernames(input) {
  const seen = new Set();
  const result = [];
  for (const value of Array.isArray(input) ? input : []) {
    const username = String(value || '')
      .trim()
      .replace(/^@/, '')
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
      .split(/[/?#]/)[0]
      .trim();
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) continue;
    const key = username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(username);
  }
  return result;
}

function getPool() {
  if (pool) return pool;
  const env = {
    ...readEnvFile(DEFAULT_ENV_PATH),
    ...readEnvFile(LOCAL_ENV_PATH),
    ...readEnvFile(PROJECT_ENV_PATH),
    ...readEnvFile(process.env.RASSILKA_MANUAL_BASES_ENV),
    ...process.env
  };
  const password = pick(env, ['MANUAL_BASES_PGPASSWORD'], '');
  if (!password) throw new Error('Запись своих баз в Postgres не настроена');
  pool = new Pool({
    host: pick(env, ['MANUAL_BASES_PGHOST'], '45.90.35.79'),
    port: Number(pick(env, ['MANUAL_BASES_PGPORT'], '5432')),
    database: pick(env, ['MANUAL_BASES_PGDATABASE'], 'my_data'),
    user: pick(env, ['MANUAL_BASES_PGUSER'], 'rassilka_manual_bases'),
    password,
    ssl: parseSsl(pick(env, ['MANUAL_BASES_PGSSL'], 'false')),
    max: 2,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
  });
  return pool;
}

function readEnvFile(path) {
  try {
    if (!path || !existsSync(path)) return {};
    return Object.fromEntries(readFileSync(path, 'utf8').split(/\r?\n/)
      .map(line => line.trim()).filter(line => line && !line.startsWith('#') && line.includes('='))
      .map(line => {
        const index = line.indexOf('=');
        return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')];
      }));
  } catch {
    return {};
  }
}

function pick(env, keys, fallback) {
  for (const key of keys) {
    const value = String(env[key] || '').trim();
    if (value) return value;
  }
  return fallback;
}

function parseSsl(value) {
  return ['1', 'true', 'yes', 'require'].includes(String(value || '').toLowerCase())
    ? { rejectUnauthorized: false }
    : false;
}
