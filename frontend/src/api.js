import { invoke } from '@tauri-apps/api/core';

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8731';
export const IS_TAURI = Boolean(window.__TAURI_INTERNALS__);

function withProfile(path, instagramProfileId) {
  if (!instagramProfileId) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}instagramProfileId=${encodeURIComponent(instagramProfileId)}`;
}

async function api(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(error.error || 'Ошибка запроса');
  }
  return response.json();
}

export const client = {
  dashboard: instagramProfileId => IS_TAURI ? invoke('get_dashboard') : api(withProfile('/dashboard', instagramProfileId)),
  createAccount: () => IS_TAURI
    ? invoke('connect_account')
    : api('/accounts/create', { method: 'POST' }),
  detectAccount: instagramProfileId => IS_TAURI
    ? invoke('connect_account')
    : api('/account/detect', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  saveCampaign: (campaign, instagramProfileId) => IS_TAURI
    ? invoke('save_campaign', { campaign })
    : api('/campaigns', { method: 'POST', body: JSON.stringify({ ...campaign, instagramProfileId }) }),
  saveIntegrationSettings: (settings, instagramProfileId) => IS_TAURI
    ? invoke('save_integration_settings', { settings })
    : api('/integrations', { method: 'POST', body: JSON.stringify({ ...settings, instagramProfileId }) }),
  checkIntegration: (provider, instagramProfileId) => IS_TAURI
    ? invoke('check_integration', { provider })
    : api('/integrations/check', { method: 'POST', body: JSON.stringify({ provider, instagramProfileId }) }),
  runProfileProbe: (input, instagramProfileId) => IS_TAURI
    ? invoke('run_profile_probe', { input })
    : api('/profile-probe/run', { method: 'POST', body: JSON.stringify({ ...input, instagramProfileId }) }),
  createCommenterBase: (input, instagramProfileId) => IS_TAURI
    ? invoke('create_commenter_base', { input })
    : api('/bases/commenters', { method: 'POST', body: JSON.stringify({ ...input, instagramProfileId }) }),
  importManualBase: (input, instagramProfileId) => IS_TAURI
    ? Promise.reject(new Error('Загрузка своей базы пока доступна в локальной веб-версии'))
    : api('/bases/manual-import', { method: 'POST', body: JSON.stringify({ ...input, instagramProfileId }) }),
  listCommenterBases: instagramProfileId => IS_TAURI
    ? Promise.resolve({ bases: [] })
    : api(withProfile('/bases/commenters', instagramProfileId)),
  listBaseCommenters: (baseId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ commenters: [] })
    : api(withProfile(`/bases/commenters/${encodeURIComponent(baseId)}`, instagramProfileId)),
  listFirstMessages: instagramProfileId => IS_TAURI
    ? Promise.resolve({ firstMessages: [] })
    : api(withProfile('/first-messages', instagramProfileId)),
  listMailings: instagramProfileId => IS_TAURI
    ? Promise.resolve({ mailings: [] })
    : api(withProfile('/mailings', instagramProfileId)),
  listMailingRecipients: (mailingId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ recipients: [] })
    : api(withProfile(`/mailings/${encodeURIComponent(mailingId)}/recipients`, instagramProfileId)),
  startMailing: (mailing, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true, mailing })
    : api('/mailings/start', { method: 'POST', body: JSON.stringify({ ...mailing, instagramProfileId }) }),
  runMailing: (mailingId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true })
    : api('/mailings/run', { method: 'POST', body: JSON.stringify({ mailingId, instagramProfileId }) }),
  pauseMailing: (mailingId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true })
    : api('/mailings/pause', { method: 'POST', body: JSON.stringify({ mailingId, instagramProfileId }) }),
  stopMailing: (mailingId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true })
    : api('/mailings/stop', { method: 'POST', body: JSON.stringify({ mailingId, instagramProfileId }) }),
  reviewMailingRecipient: (input, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true })
    : api('/mailings/review', { method: 'POST', body: JSON.stringify({ ...input, instagramProfileId }) }),
  sendMailing: (mailingId, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: false })
    : api('/mailings/send', { method: 'POST', body: JSON.stringify({ mailingId, instagramProfileId }) }),
  saveFirstMessage: (message, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true, message })
    : api('/first-messages', { method: 'POST', body: JSON.stringify({ ...message, instagramProfileId }) }),
  deleteFirstMessage: (id, instagramProfileId) => IS_TAURI
    ? Promise.resolve({ ok: true })
    : api('/first-messages/delete', { method: 'POST', body: JSON.stringify({ id, instagramProfileId }) }),
  importRows: (rows, instagramProfileId) => IS_TAURI
    ? invoke('import_rows', { rows })
    : api('/messages/import-rows', { method: 'POST', body: JSON.stringify({ rows, instagramProfileId }) }).then(result => result.imported),
  connectAccount: instagramProfileId => IS_TAURI
    ? invoke('connect_account')
    : api('/account/connect', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  confirmAccount: (username, instagramProfileId) => IS_TAURI
    ? invoke('confirm_account', { account: { username } })
    : api('/account/confirm', { method: 'POST', body: JSON.stringify({ username, instagramProfileId }) }),
  startWorker: instagramProfileId => IS_TAURI ? invoke('start_worker') : api('/worker/start', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  pauseWorker: instagramProfileId => IS_TAURI ? invoke('pause_worker') : api('/worker/pause', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  stopWorker: instagramProfileId => IS_TAURI ? invoke('stop_worker') : api('/worker/stop', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  retryFailed: instagramProfileId => IS_TAURI ? invoke('retry_failed') : api('/messages/retry-failed', { method: 'POST', body: JSON.stringify({ instagramProfileId }) }),
  retryMessage: (id, instagramProfileId) => IS_TAURI
    ? invoke('retry_message', { input: { id } })
    : api('/messages/retry', { method: 'POST', body: JSON.stringify({ id, instagramProfileId }) }),
  skipMessage: (id, instagramProfileId) => IS_TAURI
    ? invoke('skip_message', { input: { id } })
    : api('/messages/skip', { method: 'POST', body: JSON.stringify({ id, instagramProfileId }) }),
  deleteMessage: (id, instagramProfileId) => IS_TAURI
    ? invoke('delete_message', { input: { id } })
    : api('/messages/delete', { method: 'POST', body: JSON.stringify({ id, instagramProfileId }) })
};
