import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { client, IS_TAURI } from './api.js';
import { Shell } from './ui.jsx';
import { FirstMessagePage } from './firstMessages.jsx';
import {
  BaseCollectionPage,
  HomePage
} from './workspacePages.jsx';
import { MailingPage } from './mailingPage.jsx';
import { SettingsVisualPage } from './settingsVisualPage.jsx';
import {
  DEFAULT_LIBRARY, ensureProfileLibrary,
  getActiveProfileData, patchActiveProfileData, patchProfileData
} from './profileLibrary.js';
import './styles.css';
import './ux.css';
import './visual.css';
import './account.css';
import './mailing.css';
import './home.css';

const BASE_COLLECTION_TIMEOUT_MS = 30 * 60 * 1000;

function readLibrary() {
  try {
    return { ...DEFAULT_LIBRARY, ...(JSON.parse(localStorage.getItem('visualLibrary')) || {}) };
  } catch {
    return DEFAULT_LIBRARY;
  }
}

function App() {
  const [active, setActive] = useState('home');
  const [state, setState] = useState({ messages: [], events: [], stats: {}, workerState: {} });
  const [library, setLibrary] = useState(readLibrary);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const activeInstagramProfileId = library.activeInstagramProfileId;

  useEffect(() => {
    localStorage.setItem('visualLibrary', JSON.stringify(library));
  }, [library]);

  useEffect(() => {
    if (!state.account && !state.accounts?.length) return;
    setLibrary(current => ensureProfileLibrary(current, state.account, state.accounts));
  }, [state.account?.instagramProfileId, state.account?.username, state.account?.connected, state.accounts?.length]);

  async function refresh() {
    try {
      const dashboard = await client.dashboard(activeInstagramProfileId);
      setState(dashboard);
      const profileId = activeInstagramProfileId || dashboard.activeInstagramProfileId;
      const basesOk = profileId ? await refreshCommenterBases(profileId) : true;
      const messagesOk = profileId ? await refreshFirstMessages(profileId) : true;
      const mailingsOk = profileId ? await refreshMailings(profileId) : true;
      if (basesOk && messagesOk && mailingsOk) setError('');
    } catch (err) {
      setError(IS_TAURI ? String(err) : `${err.message}. Backend не отвечает.`);
    }
  }

  async function refreshCommenterBases(profileId) {
    try {
      const result = await client.listCommenterBases(profileId);
      setLibrary(current => {
        const existing = current.profileData?.[profileId]?.bases || [];
        return patchProfileData(current, profileId, { bases: mergeBases(existing, result.bases || []) });
      });
      return true;
    } catch (err) {
      setLibrary(current => {
        const existing = current.profileData?.[profileId]?.bases || [];
        return patchProfileData(current, profileId, { bases: existing.map(normalizeLocalBaseState) });
      });
      setError(err.message || String(err));
      return false;
    }
  }

  async function refreshFirstMessages(profileId) {
    try {
      const result = await client.listFirstMessages(profileId);
      setLibrary(current => patchProfileData(current, profileId, { firstMessages: result.firstMessages || [] }));
      return true;
    } catch (err) {
      setError(err.message || String(err));
      return false;
    }
  }

  async function refreshMailings(profileId) {
    try {
      const result = await client.listMailings(profileId);
      setLibrary(current => patchProfileData(current, profileId, {
        mailingQueue: result.mailings || [],
        mailingCapabilities: { realSendEnabled: Boolean(result.realSendEnabled) }
      }));
      return true;
    } catch (err) {
      setError(err.message || String(err));
      return false;
    }
  }

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => clearInterval(timer);
  }, [activeInstagramProfileId]);

  async function run(action, successMessage = '') {
    try {
      setNotice('');
      await action();
      await refresh();
      if (successMessage) setNotice(successMessage);
      return true;
    } catch (err) {
      setError(err.message || String(err));
      await refresh();
      return false;
    }
  }

  const actions = {
    start: () => run(() => client.startWorker(activeInstagramProfileId)),
    pause: () => run(() => client.pauseWorker(activeInstagramProfileId)),
    stop: () => run(() => client.stopWorker(activeInstagramProfileId)),
    connect: () => run(async () => {
      const detected = await client.detectAccount(activeInstagramProfileId);
      if (!detected.account?.connected) await client.connectAccount(activeInstagramProfileId);
    }),
    saveCampaign: form => run(() => client.saveCampaign(form, activeInstagramProfileId), 'Настройки рассылки сохранены'),
    saveIntegrations: form => run(() => client.saveIntegrationSettings(form, activeInstagramProfileId), 'Ключи сохранены'),
    saveLibrary: patch => setLibrary(current => patchActiveProfileData(current, patch)),
    startMailing: form => run(
      () => client.startMailing(form, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Рассылка запущена в безопасном режиме'
    ),
    runMailing: id => run(
      () => client.runMailing(id, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Проверка рассылки запущена'
    ),
    pauseMailing: id => run(
      () => client.pauseMailing(id, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Рассылка поставлена на паузу'
    ),
    stopMailing: id => run(
      () => client.stopMailing(id, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Рассылка остановлена'
    ),
    listMailingRecipients: id => client.listMailingRecipients(id, activeInstagramProfileId),
    reviewMailingRecipient: input => run(
      () => client.reviewMailingRecipient(input, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Изменения сохранены'
    ),
    sendMailing: id => run(
      () => client.sendMailing(id, activeInstagramProfileId).then(() => refreshMailings(activeInstagramProfileId)),
      'Отправка запущена'
    ),
    saveFirstMessage: message => run(
      () => client.saveFirstMessage(message, activeInstagramProfileId).then(() => refreshFirstMessages(activeInstagramProfileId)),
      'Первое сообщение сохранено'
    ),
    deleteFirstMessage: id => run(
      () => client.deleteFirstMessage(id, activeInstagramProfileId).then(() => refreshFirstMessages(activeInstagramProfileId)),
      'Первое сообщение удалено'
    ),
    listBaseCommenters: baseId => client.listBaseCommenters(baseId, activeInstagramProfileId),
    createCommenterBase: async base => {
      setNotice('');
      setLibrary(current => {
        const activeData = getActiveProfileData(current);
        return patchActiveProfileData(current, { bases: mergeBases([base, ...(activeData.bases || [])], []) });
      });
      try {
        const response = await client.createCommenterBase({ ...base, baseId: base.id }, activeInstagramProfileId);
        setLibrary(current => {
          const activeData = getActiveProfileData(current);
          const savedBase = {
            ...base,
            parseRunId: response?.payload?.parse_run_id || '',
            requestId: response?.payload?.request_id || ''
          };
          return patchActiveProfileData(current, {
            bases: (activeData.bases || []).map(item => item.id === base.id ? { ...item, ...savedBase } : item)
          });
        });
        await refreshCommenterBases(activeInstagramProfileId);
        setNotice('Сбор базы начался');
        return { ok: true };
      } catch (err) {
        const message = err.message || String(err);
        setError(message);
        setLibrary(current => {
          const activeData = getActiveProfileData(current);
          return patchActiveProfileData(current, {
            bases: (activeData.bases || []).map(item => item.id === base.id ? { ...item, status: 'failed', error: message } : item)
          });
        });
        return { ok: false, error: message };
      }
    },
    importManualBase: async input => {
      setNotice('');
      try {
        const response = await client.importManualBase(input, activeInstagramProfileId);
        await refreshCommenterBases(activeInstagramProfileId);
        setNotice(`Своя база «${input.name}» загружена: ${response.base?.collected || input.usernames.length} ников`);
        return { ok: true, base: response.base };
      } catch (err) {
        const message = err.message || String(err);
        setError(message);
        return { ok: false, error: message };
      }
    },
    switchInstagramProfile: id => setLibrary(current => ({ ...current, activeInstagramProfileId: id })),
    addInstagramProfile: () => run(async () => {
      const result = await client.createAccount();
      setLibrary(current => {
        const account = result.account;
        return ensureProfileLibrary({ ...current, activeInstagramProfileId: account.instagramProfileId }, account, [account]);
      });
    })
  };
  const activeLibrary = getActiveProfileData(library);

  return (
    <Shell active={active} setActive={setActive} state={state} library={library} actions={actions}>
      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" aria-live="polite">{notice}</div>}
      {active === 'home' && <HomePage state={state} library={activeLibrary} actions={actions} />}
      {active === 'bases' && <BaseCollectionPage library={activeLibrary} actions={actions} />}
      {active === 'firstMessage' && <FirstMessagePage key={activeInstagramProfileId} library={activeLibrary} actions={actions} />}
      {active === 'mailing' && <MailingPage key={activeInstagramProfileId} state={state} library={activeLibrary} actions={actions} />}
      {active === 'settings' && <SettingsVisualPage key={activeInstagramProfileId} state={state} library={activeLibrary} actions={actions} />}
    </Shell>
  );
}

createRoot(document.getElementById('root')).render(<App />);

function mergeBases(localBases, postgresBases) {
  const result = [];
  const seen = new Set();
  for (const base of postgresBases || []) {
    if (!base?.id || seen.has(base.id)) continue;
    result.push(base);
    seen.add(base.id);
  }
  for (const base of localBases || []) {
    if (!base?.id || base.source === 'postgres' || seen.has(base.id) || /^demo-/i.test(base.id)) continue;
    result.push(normalizeLocalBaseState(base));
    seen.add(base.id);
  }
  return result;
}

function normalizeLocalBaseState(base) {
  if (base?.source === 'postgres' || base?.status !== 'collecting') return base;
  const startedAt = Date.parse(base.launchedAt || base.createdAt || '');
  const isStale = !Number.isFinite(startedAt) || Date.now() - startedAt > BASE_COLLECTION_TIMEOUT_MS;
  if (!isStale) return base;
  return {
    ...base,
    status: 'failed',
    error: 'Сбор не подтвердился. Запустите сбор еще раз или проверьте подключение сбора баз.',
    failedAt: new Date().toISOString()
  };
}
