import React, { useMemo, useState } from 'react';
import { VisualField } from './workspacePages.jsx';

export function SettingsVisualPage({ state, library, actions }) {
  const integrations = state.integrations || {};
  const [draft, setDraft] = useState({
    apifyApiToken: integrations.apifyApiToken || '',
    aiApiKey: library.localKeys?.aiApiKey || '',
    metaAppSecret: integrations.metaAppSecret || '',
    metaAccessToken: integrations.metaAccessToken || '',
    metaAppId: integrations.metaAppId || '',
    instagramAccountId: integrations.instagramAccountId || '',
    metaVerifyToken: integrations.metaVerifyToken || ''
  });
  const [editing, setEditing] = useState({});
  const keys = useMemo(() => [
    ['apifyApiToken', 'Ключ от Апифай'],
    ['aiApiKey', 'Ключ от ИИ'],
    ['metaAppSecret', 'FB client_secret'],
    ['metaAccessToken', 'fb_exchange_token'],
    ['metaAppId', 'fb_client_id']
  ], []);
  function save(key) {
    setEditing(current => ({ ...current, [key]: false }));
    actions.saveLibrary({ localKeys: { ...library.localKeys, aiApiKey: draft.aiApiKey } });
    if (key !== 'aiApiKey') actions.saveIntegrations(draft);
  }
  return <section className="visual-page settings-grid">
    {keys.map(([key, label]) => <div className="key-row" key={key}>
      <VisualField label={label}>
        <input type={editing[key] ? 'text' : 'password'} value={draft[key] || ''} disabled={!editing[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} placeholder="Поле для ввода" />
      </VisualField>
      <div className="key-actions"><button onClick={() => setEditing(current => ({ ...current, [key]: true }))}>Изменить</button><button onClick={() => save(key)} disabled={!editing[key]}>Сохранить</button></div>
    </div>)}
  </section>;
}
