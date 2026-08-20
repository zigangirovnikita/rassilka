import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Plug, UserRound } from 'lucide-react';
import { StatusBadge } from './ui.jsx';

const API_STATUS_LABELS = {
  not_configured: 'Не настроено',
  missing_fields: 'Не все заполнено',
  needs_check: 'Нужно проверить',
  configured: 'Данные заполнены'
};

function ApiStatusBadge({ status }) {
  const normalized = status || 'not_configured';
  return <span className={`badge ${normalized === 'configured' ? 'connected' : normalized === 'not_configured' ? 'disconnected' : 'waiting'}`}>{API_STATUS_LABELS[normalized] || normalized}</span>;
}

function AccountCard({ account, actions }) {
  const [username, setUsername] = useState('');
  return (
    <div className="panel">
      <h2>Instagram аккаунт</h2>
      <div className="account-row"><UserRound size={28} /><div><strong>{account?.connected ? `@${account.username}` : 'Не подключен'}</strong><StatusBadge status={account?.connected ? 'connected' : 'disconnected'} /></div></div>
      <div className="inline-actions">
        <button className="primary" onClick={actions.connect}>Открыть Instagram</button>
        {!account?.connected && <><input name="instagramUsername" autoComplete="off" spellCheck={false} value={username} onChange={e => setUsername(e.target.value)} placeholder="@username" /><button onClick={() => actions.confirm(username)}>Подтвердить аккаунт</button></>}
      </div>
    </div>
  );
}

function CampaignSettings({ campaign, actions }) {
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!campaign || dirty) return;
    setForm({ name: campaign.name, dailyLimit: campaign.daily_limit, minIntervalMinutes: campaign.min_interval_minutes, maxIntervalMinutes: campaign.max_interval_minutes, scheduleStart: campaign.schedule_start, scheduleEnd: campaign.schedule_end });
  }, [campaign, dirty]);
  if (!form) return null;
  const set = patch => {
    setDirty(true);
    setForm(current => ({ ...current, ...patch }));
  };
  async function save(event) {
    event.preventDefault();
    await actions.saveCampaign(form);
    setDirty(false);
  }
  return (
    <form className="panel settings-form" onSubmit={save}>
      <div className="form-title"><h2>Настройки очереди</h2><p className="muted">Эти правила защищают аккаунт от слишком быстрой отправки.</p></div>
      <label>Название рассылки<input name="campaignName" autoComplete="off" value={form.name} onChange={e => set({ name: e.target.value })} /></label>
      <label>Лимит сообщений в день<input name="dailyLimit" type="number" min="1" inputMode="numeric" value={form.dailyLimit} onChange={e => set({ dailyLimit: Number(e.target.value) })} /></label>
      <label>Рабочее время с<input name="scheduleStart" type="time" value={form.scheduleStart} onChange={e => set({ scheduleStart: e.target.value })} /></label>
      <label>Рабочее время до<input name="scheduleEnd" type="time" value={form.scheduleEnd} onChange={e => set({ scheduleEnd: e.target.value })} /></label>
      <label>Пауза минимум, минут<input name="minInterval" type="number" min="0" inputMode="numeric" value={form.minIntervalMinutes} onChange={e => set({ minIntervalMinutes: Number(e.target.value) })} /></label>
      <label>Пауза максимум, минут<input name="maxInterval" type="number" min="0" inputMode="numeric" value={form.maxIntervalMinutes} onChange={e => set({ maxIntervalMinutes: Number(e.target.value) })} /></label>
      <p className="settings-hint">Пример: если поставить от 15 до 40 минут, приложение будет делать случайную паузу между сообщениями в этом диапазоне.</p>
      <button className="primary">Сохранить настройки</button>
    </form>
  );
}

function IntegrationSettings({ integrations, actions }) {
  const [form, setForm] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setForm({
      metaAppId: integrations?.metaAppId || '',
      metaAppSecret: integrations?.metaAppSecret || '',
      instagramAccountId: integrations?.instagramAccountId || '',
      metaAccessToken: integrations?.metaAccessToken || '',
      metaVerifyToken: integrations?.metaVerifyToken || '',
      apifyApiToken: integrations?.apifyApiToken || ''
    });
  }, [integrations]);
  if (!form) return null;
  const set = patch => setForm(current => ({ ...current, ...patch }));
  const callbackUrl = integrations?.metaCallbackUrl || '';
  async function save(event) {
    event.preventDefault();
    await actions.saveIntegrations(form);
  }
  async function copyCallback() {
    if (!callbackUrl) return;
    await navigator.clipboard.writeText(callbackUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <form className="panel api-settings" onSubmit={save}>
      <div className="section-head">
        <div><h2>Настройки пользователя</h2><p className="muted">Здесь хранятся ключи, которые потом будут использовать Meta API, Webhooks и Apify.</p></div>
        <button className="primary"><KeyRound size={16} />Сохранить ключи</button>
      </div>

      <div className="api-section">
        <div className="api-section-head">
          <div><strong>Instagram / Meta</strong><span>Для входящих сообщений и ответов через Meta API.</span></div>
          <ApiStatusBadge status={integrations?.metaStatus} />
        </div>
        <div className="settings-form">
          <label>App ID<input value={form.metaAppId} onChange={e => set({ metaAppId: e.target.value })} autoComplete="off" /></label>
          <label>App Secret<input type="password" value={form.metaAppSecret} onChange={e => set({ metaAppSecret: e.target.value })} autoComplete="off" /></label>
          <label>Instagram Account ID<input value={form.instagramAccountId} onChange={e => set({ instagramAccountId: e.target.value })} autoComplete="off" /></label>
          <label>Access Token<input type="password" value={form.metaAccessToken} onChange={e => set({ metaAccessToken: e.target.value })} autoComplete="off" /></label>
          <label>Verify Token для Webhook<input value={form.metaVerifyToken} onChange={e => set({ metaVerifyToken: e.target.value })} autoComplete="off" /></label>
          <label>Callback URL<input value={callbackUrl} readOnly /></label>
        </div>
        <div className="inline-actions">
          <button type="button" onClick={copyCallback}><Copy size={16} />{copied ? 'Скопировано' : 'Скопировать Callback URL'}</button>
          <button type="button" onClick={() => actions.checkIntegration('meta')}><Plug size={16} />Проверить подключение</button>
        </div>
        <ol className="settings-flow">
          <li>Создайте Meta App и получите Access Token с Instagram Account ID.</li>
          <li>Вставьте данные здесь и сохраните.</li>
          <li>Скопируйте Callback URL и Verify Token в Meta Webhooks.</li>
          <li>Включите подписку на новые сообщения.</li>
        </ol>
      </div>

      <div className="api-section">
        <div className="api-section-head">
          <div><strong>Apify</strong><span>Для будущего сбора доноров и баз через внешние акторы.</span></div>
          <ApiStatusBadge status={integrations?.apifyStatus} />
        </div>
        <label>Apify API Token<input type="password" value={form.apifyApiToken} onChange={e => set({ apifyApiToken: e.target.value })} autoComplete="off" /></label>
        <button type="button" onClick={() => actions.checkIntegration('apify')}><Check size={16} />Проверить токен</button>
      </div>
    </form>
  );
}

export function SettingsPage({ campaign, account, integrations, actions }) {
  return (
    <div className="stack">
      <div className="two-col">
        <AccountCard account={account} actions={actions} />
        <CampaignSettings campaign={campaign} actions={actions} />
      </div>
      <IntegrationSettings integrations={integrations} actions={actions} />
    </div>
  );
}
