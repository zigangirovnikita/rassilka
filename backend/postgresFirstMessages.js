import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';

const { Pool } = pg;
const DEFAULT_ENV_PATH = '/root/rassilka_first_messages.env';
const DEFAULT_HOST = '45.90.35.79';
const DEFAULT_DATABASE = 'my_data';
const DEFAULT_USER = 'rassilka_first_messages';
let pool = null;

export async function upsertFirstMessageInPostgres(message) {
  await getPool().query(`
    INSERT INTO komentatory.first_message_templates
      (workspace_id, instagram_profile_id, template_id, name, text, status, sent_count, created_at, updated_at, deleted_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now()), $9::timestamptz, CASE WHEN $6 = 'deleted' THEN $9::timestamptz ELSE NULL END)
    ON CONFLICT (workspace_id, instagram_profile_id, template_id) DO UPDATE SET
      name = excluded.name,
      text = excluded.text,
      status = excluded.status,
      sent_count = GREATEST(komentatory.first_message_templates.sent_count, excluded.sent_count),
      updated_at = excluded.updated_at,
      deleted_at = CASE WHEN excluded.status = 'deleted' THEN excluded.updated_at ELSE NULL END
  `, [
    message.workspaceId,
    message.instagramProfileId,
    message.id,
    message.name,
    message.text,
    message.status,
    message.sentCount || 0,
    message.createdAt || null,
    message.updatedAt
  ]);
}

export async function softDeleteFirstMessageInPostgres({ workspaceId, instagramProfileId, id, updatedAt }) {
  const result = await getPool().query(`
    UPDATE komentatory.first_message_templates
    SET status = 'deleted', updated_at = $4::timestamptz, deleted_at = $4::timestamptz
    WHERE workspace_id = $1 AND instagram_profile_id = $2 AND template_id = $3
  `, [workspaceId, instagramProfileId, id, updatedAt]);
  if (!result.rowCount) throw new Error('Первое сообщение не найдено в Postgres');
}

function getPool() {
  if (pool) return pool;
  const config = readConfig();
  if (!config.password) throw new Error('Postgres для первых сообщений не настроен');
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

function readConfig() {
  const fileEnv = readEnvFile(process.env.RASSILKA_FIRST_MESSAGES_ENV || DEFAULT_ENV_PATH);
  const env = { ...fileEnv, ...process.env };
  return {
    host: pick(env, ['FIRST_MESSAGES_PGHOST', 'PGHOST', 'POSTGRES_HOST', 'DB_HOST'], DEFAULT_HOST),
    port: Number(pick(env, ['FIRST_MESSAGES_PGPORT', 'PGPORT', 'POSTGRES_PORT', 'DB_PORT'], '5432')),
    database: pick(env, ['FIRST_MESSAGES_PGDATABASE', 'PGDATABASE', 'POSTGRES_DB', 'DB_NAME'], DEFAULT_DATABASE),
    user: pick(env, ['FIRST_MESSAGES_PGUSER', 'PGUSER', 'POSTGRES_USER', 'DB_USER'], DEFAULT_USER),
    password: pick(env, ['FIRST_MESSAGES_PGPASSWORD', 'PGPASSWORD', 'POSTGRES_PASSWORD', 'DB_PASSWORD'], ''),
    ssl: parseSsl(pick(env, ['FIRST_MESSAGES_PGSSL', 'PGSSL', 'POSTGRES_SSL', 'DB_SSL'], 'false'))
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
          return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')];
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
