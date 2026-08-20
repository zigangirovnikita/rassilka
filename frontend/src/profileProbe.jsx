import React, { useState } from 'react';
import { Camera, Send } from 'lucide-react';

const DEFAULT_PROFILE = 'nik.kontent';
const DEFAULT_WEBHOOK = 'https://n8n.marketologii.ru/webhook/skrin_i_opisanie_123';

export function ProfileProbePage({ runs, actions }) {
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [webhookUrl, setWebhookUrl] = useState(DEFAULT_WEBHOOK);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await actions.runProfileProbe({ username: profile, webhookUrl });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack">
      <form className="panel probe-form" onSubmit={submit}>
        <div className="section-head">
          <div>
            <h2>Тест профиля</h2>
            <p className="muted">Открывает один Instagram-профиль в сохраненной сессии, собирает видимые данные, делает скрин и отправляет все в N8N.</p>
          </div>
          <button className="primary" disabled={busy}><Camera size={16} />{busy ? 'Выполняется...' : 'Собрать и отправить'}</button>
        </div>
        <div className="settings-form">
          <label>Instagram username или URL<input value={profile} onChange={event => setProfile(event.target.value)} autoComplete="off" spellCheck={false} /></label>
          <label>N8N Webhook URL<input value={webhookUrl} onChange={event => setWebhookUrl(event.target.value)} autoComplete="off" spellCheck={false} /></label>
        </div>
        <div className="probe-safety">
          <strong>Безопасный режим</strong>
          <span>Этот тест не нажимает Direct, не вставляет текст и не отправляет сообщения. Только просмотр профиля, DOM-данные, screenshot и POST в webhook.</span>
        </div>
      </form>

      <div className="panel">
        <h2>Последние тесты</h2>
        {runs?.length ? <div className="probe-runs">{runs.map(run => <ProbeRun key={run.id} run={run} />)}</div> : <div className="empty-state"><p>Запусков пока нет.</p></div>}
      </div>
    </section>
  );
}

function ProbeRun({ run }) {
  const profile = run.profile || {};
  const response = run.n8nResponseParsed ?? run.n8nResponse;
  return (
    <article className={`probe-run ${run.status}`}>
      <div className="probe-run-head">
        <div>
          <strong>@{run.username}</strong>
          <span>{run.profileUrl}</span>
        </div>
        <span className={`badge ${run.status === 'success' ? 'connected' : run.status === 'failed' ? 'failed' : 'waiting'}`}>{statusLabel(run.status)}</span>
      </div>
      <div className="probe-grid">
        <Info label="N8N" value={run.n8nStatus ? `HTTP ${run.n8nStatus}` : '-'} />
        <Info label="Скрин" value={run.screenshotBytes ? `${Math.round(run.screenshotBytes / 1024)} KB` : '-'} />
        <Info label="Сообщение" value={profile.canMessage ? 'Кнопка видна' : 'Не найдено'} />
        <Info label="Профиль" value={profile.isPrivate ? 'Закрытый' : profile.profileUnavailable ? 'Недоступен' : 'Открыт'} />
      </div>
      {profile.bio && <div className="probe-block"><strong>Bio</strong><p>{profile.bio}</p></div>}
      {profile.visibleContent?.length > 0 && (
        <div className="probe-block">
          <strong>Видимый контент</strong>
          {profile.visibleContent.map(item => <a key={item.url} href={item.url} target="_blank" rel="noreferrer">{item.url}</a>)}
        </div>
      )}
      {response && <div className="probe-block"><strong>Ответ N8N</strong><pre>{typeof response === 'string' ? response : JSON.stringify(response, null, 2)}</pre></div>}
      {run.error && <div className="probe-block error-text"><strong>Ошибка</strong><p>{run.error}</p></div>}
    </article>
  );
}

function Info({ label, value }) {
  return <div className="probe-info"><span>{label}</span><strong>{value}</strong></div>;
}

function statusLabel(status) {
  if (status === 'success') return 'Готово';
  if (status === 'failed') return 'Ошибка';
  if (status === 'running') return 'В работе';
  return status || '-';
}
