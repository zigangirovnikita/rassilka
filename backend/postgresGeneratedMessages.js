import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';

const { Pool } = pg;
const DEFAULT_ENV_PATH = '/root/rassilka_generated_messages.env';
const DEFAULT_HOST = '45.90.35.79';
const DEFAULT_DATABASE = 'my_data';
const DEFAULT_USER = 'rassilka_generated_messages';
let pool = null;

export async function saveGeneratedMessageInPostgres(message) {
  const config = readConfig();
  if (!config.password) {
    throw new Error('Postgres writer для сгенерированных сообщений не настроен');
  }
  const client = await getPool(config).connect();
  try {
    await client.query(`
      INSERT INTO komentatory.generated_messages
        (workspace_id, instagram_profile_id, mailing_id, recipient_id, base_id,
         username, profile_url, first_message_template_id, generated_message_text,
         generation_status, generation_error, n8n_response, dry_run_safe,
         created_at, updated_at, generated_at)
      VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16)
      ON CONFLICT (workspace_id, instagram_profile_id, recipient_id) DO UPDATE SET
        mailing_id = excluded.mailing_id,
        base_id = excluded.base_id,
        username = excluded.username,
        profile_url = excluded.profile_url,
        first_message_template_id = excluded.first_message_template_id,
        generated_message_text = excluded.generated_message_text,
        generation_status = excluded.generation_status,
        generation_error = excluded.generation_error,
        n8n_response = excluded.n8n_response,
        dry_run_safe = excluded.dry_run_safe,
        updated_at = excluded.updated_at,
        generated_at = excluded.generated_at
    `, [
      message.workspaceId,
      message.instagramProfileId,
      message.mailingId,
      message.recipientId,
      message.baseId,
      message.username,
      message.profileUrl,
      message.firstMessageTemplateId,
      message.generatedMessageText,
      message.generationStatus,
      message.generationError || null,
      JSON.stringify(message.n8nResponse || {}),
      Boolean(message.dryRunSafe),
      message.createdAt,
      message.updatedAt,
      message.generatedAt
    ]);
    return { ok: true };
  } finally {
    client.release();
  }
}

function getPool(config) {
  if (pool) return pool;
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
  const fileEnv = readEnvFile(process.env.RASSILKA_GENERATED_MESSAGES_ENV || DEFAULT_ENV_PATH);
  const env = { ...fileEnv, ...process.env };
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
