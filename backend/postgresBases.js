import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';

const { Pool } = pg;
const DEFAULT_READER_ENV_PATH = '/root/rassilka_app_reader.env';
const LOCAL_READER_ENV_PATH = 'storage/rassilka_app_reader.env';
const PROJECT_ENV_PATH = '.env';
const DEFAULT_HOST = '45.90.35.79';
const DEFAULT_DATABASE = 'my_data';
const DEFAULT_USER = 'rassilka_app_reader';
let pool = null;

export async function listCommenterBases(db, instagramProfileId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  const workspaceId = getWorkspaceId(db);
  const result = await getPool().query(`
    SELECT
      b.base_id AS id,
      b.base_name AS name,
      CASE WHEN b.source_type = 'manual' THEN 'Своя база' ELSE
        COALESCE(NULLIF((
          SELECT c.source_author_username
          FROM komentatory.vse_komentatory c
          WHERE c.workspace_id = b.workspace_id
            AND c.instagram_profile_id = b.instagram_profile_id
            AND c.base_id = b.base_id
            AND COALESCE(c.source_author_username, '') <> ''
          LIMIT 1
        ), ''), '@instagram')
      END AS author,
      b.source_url AS "reelUrl",
      b.source_type AS "sourceType",
      b.status,
      COALESCE(b.collected_count, 0)::integer AS collected,
      b.created_at AS "createdAt",
      b.updated_at AS "updatedAt"
    FROM komentatory.bazy b
    WHERE b.workspace_id = $1 AND b.instagram_profile_id = $2
    ORDER BY b.created_at DESC NULLS LAST, b.updated_at DESC NULLS LAST, b.base_name ASC
  `, [workspaceId, instagramProfileId]);
  return result.rows.map(normalizeBaseRow);
}

export async function listBaseCommenters(db, instagramProfileId, baseId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  if (!baseId) throw new Error('База не выбрана');
  const workspaceId = getWorkspaceId(db);
  const result = await getPool().query(`
    SELECT to_jsonb(c) AS raw
    FROM komentatory.vse_komentatory c
    WHERE c.workspace_id = $1 AND c.instagram_profile_id = $2 AND c.base_id = $3
    LIMIT 1000
  `, [workspaceId, instagramProfileId, baseId]);
  return result.rows.map((row, index) => normalizeCommenterRow(row.raw || {}, index));
}

export async function listCommentersForMailing(db, instagramProfileId, baseId) {
  if (!instagramProfileId) throw new Error('Instagram профиль не выбран');
  if (!baseId) throw new Error('База не выбрана');
  const workspaceId = getWorkspaceId(db);
  const result = await getPool().query(`
    SELECT to_jsonb(c) AS raw
    FROM komentatory.vse_komentatory c
    WHERE c.workspace_id = $1 AND c.instagram_profile_id = $2 AND c.base_id = $3
    ORDER BY c.id ASC NULLS LAST
    LIMIT 100000
  `, [workspaceId, instagramProfileId, baseId]);
  return result.rows.map((row, index) => {
    const raw = row.raw || {};
    return { ...normalizeCommenterRow(raw, index), raw };
  });
}

function getWorkspaceId(db) {
  const row = db.prepare('SELECT workspace_id AS workspaceId FROM app_identity WHERE id = 1').get();
  if (!row?.workspaceId) throw new Error('Не найден workspace_id приложения');
  return row.workspaceId;
}

function getPool() {
  if (pool) return pool;
  const config = readReaderConfig();
  if (!config.password) {
    throw new Error('Postgres read-only пароль не настроен. Укажите PG_PASSWORD, RASSILKA_APP_READER_ENV или файл storage/rassilka_app_reader.env.');
  }
  pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl,
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
  });
  return pool;
}

function readReaderConfig() {
  const env = {
    ...readEnvFile(DEFAULT_READER_ENV_PATH),
    ...readEnvFile(LOCAL_READER_ENV_PATH),
    ...readEnvFile(PROJECT_ENV_PATH),
    ...readEnvFile(process.env.RASSILKA_APP_READER_ENV),
    ...process.env
  };
  return {
    host: pick(env, ['PGHOST', 'POSTGRES_HOST', 'DB_HOST'], DEFAULT_HOST),
    port: Number(pick(env, ['PGPORT', 'POSTGRES_PORT', 'DB_PORT'], '5432')),
    database: pick(env, ['PGDATABASE', 'POSTGRES_DB', 'DB_NAME'], DEFAULT_DATABASE),
    user: pick(env, ['PGUSER', 'POSTGRES_USER', 'DB_USER'], DEFAULT_USER),
    password: pick(env, ['PGPASSWORD', 'POSTGRES_PASSWORD', 'DB_PASSWORD'], ''),
    ssl: parseSsl(pick(env, ['PGSSL', 'POSTGRES_SSL', 'DB_SSL'], 'false'))
  };
}

function readEnvFile(path) {
  try {
    if (!path || !existsSync(path)) return {};
    return Object.fromEntries(
      readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#') && line.includes('='))
        .map(line => {
          const index = line.indexOf('=');
          const key = line.slice(0, index).trim();
          const value = line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
          return [key, value];
        })
    );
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

function normalizeBaseRow(row) {
  return {
    id: String(row.id || ''),
    name: String(row.name || 'Без названия'),
    author: row.sourceType === 'manual' ? 'Своя база' : normalizeAuthor(row.author),
    reelUrl: String(row.reelUrl || ''),
    sourceType: String(row.sourceType || 'reel'),
    status: normalizeStatus(row.status),
    collected: Number(row.collected || 0),
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null,
    source: 'postgres'
  };
}

function normalizeCommenterRow(raw, index) {
  const username = raw.commenter_username || raw.instagram_username || raw.username || raw.owner_username || raw.user_username || raw.nickname || '';
  return {
    id: raw.id || raw.commenter_id || `${raw.base_id || 'commenter'}-${index}`,
    username: normalizeAuthor(username),
    fullName: stringValue(raw.commenter_full_name || raw.full_name || raw.name),
    profileUrl: raw.profile_url || raw.commenter_profile_url || (username ? `https://www.instagram.com/${String(username).replace(/^@/, '')}/` : ''),
    commentText: raw.comment_text || raw.text || raw.comment || '',
    commentCreatedAt: raw.comment_created_at_utc || raw.created_at_utc || raw.comment_created_at || null,
    commentLikeCount: numberValue(raw.comment_like_count),
    isPrivate: booleanValue(raw.commenter_is_private),
    isVerified: booleanValue(raw.commenter_is_verified),
    sourceAuthorUsername: normalizeAuthor(raw.source_author_username),
    sourceUrl: raw.source_url || '',
    contactStatus: stringValue(raw.contact_status || 'new'),
    sendStatus: stringValue(raw.send_status || 'not_queued'),
    replyStatus: stringValue(raw.reply_status || 'no_reply'),
    leadStatus: stringValue(raw.lead_status || 'none'),
    paymentStatus: stringValue(raw.payment_status || 'none')
  };
}

function stringValue(value) {
  return String(value ?? '').trim();
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function booleanValue(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function normalizeAuthor(value) {
  const text = String(value || '').trim();
  if (!text) return '@instagram';
  return text.startsWith('@') ? text : `@${text}`;
}

function normalizeStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (['ready', 'failed', 'collecting'].includes(status)) return status;
  return status || 'collecting';
}
