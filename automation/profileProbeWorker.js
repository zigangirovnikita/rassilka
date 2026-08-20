import { openChromeContext } from './instagramWorker.js';

const PROFILE_WAIT_MS = 5000;

export async function runProfileProbe({ appRoot, identity, account, username, profileUrl, webhookUrl }) {
  const context = await openChromeContext(appRoot, account.profileDir);
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(PROFILE_WAIT_MS);

    const screenshot = await page.screenshot({ type: 'jpeg', quality: 78, fullPage: false });
    const payload = {
      event: 'instagram_profile_probe',
      commenter: { username },
      screenshot: {
        contentType: 'image/jpeg',
        encoding: 'base64',
        bytes: screenshot.length,
        data: screenshot.toString('base64')
      },
      meta: {
        app: 'rassilka',
        mode: 'single_profile_probe',
        workspace_id: identity?.workspaceId || '',
        instagram_profile_id: account?.instagramProfileId || '',
        createdAt: new Date().toISOString()
      }
    };
    const n8n = await postToWebhook(webhookUrl, payload);
    return {
      username,
      instagramProfileId: account?.instagramProfileId || '',
      profile: null,
      n8nStatus: n8n.status,
      n8nResponse: n8n.body,
      screenshotBytes: screenshot.length
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function postToWebhook(webhookUrl, payload) {
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!response.ok) {
    throw new Error(`N8N ответил ${response.status}: ${text.slice(0, 300)}`);
  }
  return { status: response.status, body: stripLargeFields(body) };
}

function stripLargeFields(value) {
  if (Array.isArray(value)) return value.map(stripLargeFields);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const [key, item] of Object.entries(value)) {
    if (['data', 'base64'].includes(key) && typeof item === 'string' && item.length > 1000) {
      clean[key] = `[removed ${item.length} chars]`;
    } else {
      clean[key] = stripLargeFields(item);
    }
  }
  return clean;
}
