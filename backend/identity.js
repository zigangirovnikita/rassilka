import { createHash } from 'node:crypto';

export function getAppIdentity(db) {
  const row = db.prepare('SELECT workspace_id AS workspaceId, created_at AS createdAt FROM app_identity WHERE id = 1').get();
  return row || null;
}

export function makeInstagramProfileId(seed) {
  return `igp_${createHash('sha256').update(String(seed || new Date().toISOString())).digest('hex').slice(0, 16)}`;
}
