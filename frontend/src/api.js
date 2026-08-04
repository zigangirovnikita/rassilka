import { invoke } from '@tauri-apps/api/core';

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8731';
export const IS_TAURI = Boolean(window.__TAURI_INTERNALS__);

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
  dashboard: () => IS_TAURI ? invoke('get_dashboard') : api('/dashboard'),
  saveCampaign: campaign => IS_TAURI
    ? invoke('save_campaign', { campaign })
    : api('/campaigns', { method: 'POST', body: JSON.stringify(campaign) }),
  importRows: rows => IS_TAURI
    ? invoke('import_rows', { rows })
    : api('/messages/import-rows', { method: 'POST', body: JSON.stringify({ rows }) }).then(result => result.imported),
  connectAccount: () => IS_TAURI
    ? invoke('connect_account')
    : api('/account/connect', { method: 'POST' }),
  confirmAccount: username => IS_TAURI
    ? invoke('confirm_account', { account: { username } })
    : api('/account/confirm', { method: 'POST', body: JSON.stringify({ username }) }),
  startWorker: () => IS_TAURI ? invoke('start_worker') : api('/worker/start', { method: 'POST' }),
  pauseWorker: () => IS_TAURI ? invoke('pause_worker') : api('/worker/pause', { method: 'POST' }),
  stopWorker: () => IS_TAURI ? invoke('stop_worker') : api('/worker/stop', { method: 'POST' }),
  retryFailed: () => IS_TAURI ? invoke('retry_failed') : api('/messages/retry-failed', { method: 'POST' }),
  retryMessage: id => IS_TAURI
    ? invoke('retry_message', { input: { id } })
    : api('/messages/retry', { method: 'POST', body: JSON.stringify({ id }) }),
  skipMessage: id => IS_TAURI
    ? invoke('skip_message', { input: { id } })
    : api('/messages/skip', { method: 'POST', body: JSON.stringify({ id }) }),
  deleteMessage: id => IS_TAURI
    ? invoke('delete_message', { input: { id } })
    : api('/messages/delete', { method: 'POST', body: JSON.stringify({ id }) })
};
