import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertCircle, CheckCircle2, FileSpreadsheet, Pause, Play, RefreshCcw,
  Square, Trash2, Upload, UserRound
} from 'lucide-react';
import { client, IS_TAURI } from './api.js';
import { dedupeRows, parseBlocks, parseCsvText, parseFileRows, parseSharedMessage } from './importUtils.js';
import { EventList, MessagePreview, Shell, StatCard, StatusBadge, STATUS_LABELS, WORKER_LABELS, formatTime } from './ui.jsx';
import './styles.css';
import './ux.css';

function ReadinessItem({ ready, title, text, action, actionLabel }) {
  const Icon = ready ? CheckCircle2 : AlertCircle;
  return (
    <div className={ready ? 'ready-item ok' : 'ready-item'}>
      <Icon size={18} />
      <div>
        <strong>{title}</strong>
        <span>{text}</span>
      </div>
      {!ready && action && <button onClick={action}>{actionLabel}</button>}
    </div>
  );
}

function Home({ state, actions, go }) {
  const worker = state.workerState || {};
  const next = state.nextMessage;
  const accountReady = Boolean(state.account?.connected);
  const queueReady = (state.stats?.waiting || 0) > 0;
  const limitReady = (state.stats?.sentToday || 0) < (state.campaign?.daily_limit || 0);
  const scheduleReady = Boolean(state.campaign?.schedule_start && state.campaign?.schedule_end);
  const canLaunch = worker.canStart && accountReady && queueReady && limitReady && scheduleReady;
  const blockedReason = !accountReady
    ? 'Подключите Instagram аккаунт.'
    : !queueReady
      ? 'Добавьте сообщения в очередь.'
      : !limitReady
        ? 'Дневной лимит уже исчерпан.'
        : !scheduleReady
          ? 'Проверьте рабочее время в настройках.'
          : worker.step || 'Можно запускать.';
  return (
    <section className="stack">
      <div className="hero-panel">
        <div>
          <p className="eyebrow">Панель запуска</p>
          <h1>{WORKER_LABELS[worker.status] || 'Остановлен'}</h1>
          <p>{blockedReason}</p>
          {worker.nextRunAt && <p className="next-run">Следующая попытка: {formatTime(worker.nextRunAt)}</p>}
        </div>
        <div className="controls">
          <button className="primary launch-button" onClick={actions.start} disabled={!canLaunch}><Play size={18} />Запустить рассылку</button>
          <button onClick={actions.pause} disabled={!worker.canPause}><Pause size={18} />Пауза</button>
          <button onClick={actions.stop} disabled={!worker.canStop}><Square size={18} />Стоп</button>
        </div>
      </div>
      <div className="panel readiness-panel">
        <div className="section-head compact"><h2>Готовность к запуску</h2><button onClick={() => go('import')}>Добавить сообщения</button></div>
        <div className="readiness-grid">
          <ReadinessItem ready={accountReady} title="Instagram" text={accountReady ? `Подключен @${state.account.username}` : 'Нужно один раз открыть Chrome и войти.'} action={() => go('settings')} actionLabel="Подключить" />
          <ReadinessItem ready={queueReady} title="Очередь" text={queueReady ? `${state.stats.waiting} сообщений ждут отправки.` : 'Нет сообщений со статусом «Ждет».'} action={() => go('import')} actionLabel="Импорт" />
          <ReadinessItem ready={limitReady} title="Лимит" text={`${state.stats?.sentToday || 0}/${state.campaign?.daily_limit || 100} отправлено сегодня.`} action={() => go('settings')} actionLabel="Изменить" />
          <ReadinessItem ready={scheduleReady} title="Время" text={scheduleReady ? `Работает с ${state.campaign.schedule_start} до ${state.campaign.schedule_end}.` : 'Рабочее время не задано.'} action={() => go('settings')} actionLabel="Настроить" />
        </div>
      </div>
      <div className="stats-grid">
        <StatCard label="Отправлено" value={state.stats?.success || 0} />
        <StatCard label="Ждет" value={state.stats?.waiting || 0} />
        <StatCard label="Ошибки" value={state.stats?.failed || 0} />
        <StatCard label="Лимит сегодня" value={`${state.stats?.sentToday || 0}/${state.campaign?.daily_limit || 100}`} />
      </div>
      <div className="two-col">
        <div className="panel">
          <h2>Следующее сообщение</h2>
          {next ? <MessagePreview item={next} /> : <div className="empty-state"><p>Очередь пустая.</p><button onClick={() => go('import')}>Добавить сообщения</button></div>}
        </div>
        <div className="panel">
          <h2>Перед запуском проверьте</h2>
          <ol className="steps">
            <li>Аккаунт Instagram подключен в отдельном Chrome-профиле.</li>
            <li>В очереди есть сообщения со статусом «Ждет».</li>
            <li>Лимит и рабочее время подходят для сегодняшней отправки.</li>
            <li>В предпросмотре нет лишних или ошибочных сообщений.</li>
          </ol>
        </div>
      </div>
      <EventList events={state.events?.slice(0, 8) || []} />
    </section>
  );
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

function Contacts({ messages, actions }) {
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(() => new Set());
  const filtered = filter === 'all' ? messages : messages.filter(item => item.status === filter);
  const selectedIds = [...selected].filter(id => filtered.some(item => item.id === id));
  const toggle = id => setSelected(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const selectAll = checked => setSelected(checked ? new Set(filtered.map(item => item.id)) : new Set());
  async function bulk(action) {
    for (const id of selectedIds) await action(id);
    setSelected(new Set());
  }
  return (
    <div className="panel">
      <div className="section-head">
        <div><h2>Очередь сообщений</h2><p className="muted">Здесь видно, что будет отправлено, что уже ушло и где были ошибки.</p></div>
        <div className="filters">
          {['all', 'waiting', 'success', 'failed', 'skipped'].map(id => <button key={id} className={filter === id ? 'chip active' : 'chip'} onClick={() => setFilter(id)}>{id === 'all' ? 'Все' : STATUS_LABELS[id]}</button>)}
          <button onClick={actions.retryFailed}><RefreshCcw size={16} />Повторить ошибки</button>
        </div>
      </div>
      {selectedIds.length > 0 && (
        <div className="bulk-bar">
          <strong>Выбрано: {selectedIds.length}</strong>
          <button onClick={() => bulk(actions.retryMessage)}><RefreshCcw size={16} />Вернуть в очередь</button>
          <button onClick={() => bulk(actions.skipMessage)}>Пропустить</button>
          <button className="danger" onClick={() => window.confirm(`Удалить выбранные сообщения: ${selectedIds.length}?`) && bulk(actions.deleteMessage)}><Trash2 size={16} />Удалить</button>
        </div>
      )}
      <div className="data-table contacts-table">
        <div className="table-head">
          <label className="check-cell"><input type="checkbox" checked={filtered.length > 0 && selectedIds.length === filtered.length} onChange={event => selectAll(event.target.checked)} aria-label="Выбрать все сообщения" /></label>
          <span>Ник</span><span>Сообщение</span><span>Статус</span><span>Ошибка</span><span></span>
        </div>
        {filtered.map(item => <MessageRow key={item.id} item={item} actions={actions} selected={selected.has(item.id)} onSelect={() => toggle(item.id)} />)}
      </div>
      {!filtered.length && <div className="empty-state"><p>{filter === 'all' ? 'Очередь пока пустая.' : `Нет сообщений со статусом «${STATUS_LABELS[filter]}».`}</p></div>}
    </div>
  );
}

function MessageRow({ item, actions, selected, onSelect }) {
  return (
    <div className="table-row">
      <label className="check-cell"><input type="checkbox" checked={selected} onChange={onSelect} aria-label={`Выбрать сообщение для @${item.instagram_username}`} /></label>
      <span>@{item.instagram_username}</span>
      <span className="message-cell">{item.message_text}</span>
      <StatusBadge status={item.status} />
      <span className="muted">{item.error || ''}</span>
      <span className="row-actions">
        {item.status !== 'waiting' && <button title="Вернуть в очередь" aria-label={`Вернуть @${item.instagram_username} в очередь`} onClick={() => actions.retryMessage(item.id)}><RefreshCcw size={16} />В очередь</button>}
        {item.status === 'waiting' && <button title="Пропустить" onClick={() => actions.skipMessage(item.id)}>Пропуск</button>}
        <button className="icon-danger" title="Удалить" aria-label={`Удалить сообщение для @${item.instagram_username}`} onClick={() => window.confirm(`Удалить сообщение для @${item.instagram_username}?`) && actions.deleteMessage(item.id)}><Trash2 size={16} /></button>
      </span>
    </div>
  );
}

function ImportPage({ onImport, error }) {
  const [mode, setMode] = useState('shared');
  const [names, setNames] = useState('@user1\n@user2');
  const [message, setMessage] = useState('Привет!\n\nЭто многострочное сообщение.');
  const [blocks, setBlocks] = useState('@user1\nПривет, Анна!\n\nКак дела?\n\n---\n@user2\nДобрый день!\nТекст с переносами.');
  const [csv, setCsv] = useState('username,message\nuser1,"Привет!"');
  const [fileRows, setFileRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const rows = useMemo(() => dedupeRows(mode === 'shared' ? parseSharedMessage(names, message) : mode === 'blocks' ? parseBlocks(blocks) : mode === 'csv' ? parseCsvText(csv, message) : fileRows), [mode, names, message, blocks, csv, fileRows]);
  const rawCount = mode === 'shared'
    ? names.split(/\r?\n/).filter(Boolean).length
    : mode === 'blocks'
      ? blocks.split(/\r?\n-{3,}\r?\n/g).filter(block => block.trim()).length
      : mode === 'csv'
        ? Math.max(0, csv.split(/\r?\n/).filter(Boolean).length - 1)
        : fileRows.length;
  const skippedCount = Math.max(0, rawCount - rows.length);
  async function upload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setFileRows(await parseFileRows(file));
    setMode('file');
  }
  return (
    <div className="import-layout">
      <div className="panel">
        <div className="section-head"><div><h2>Импорт сообщений</h2><p className="muted">Самый простой способ - загрузить Excel или CSV с никами и текстами.</p></div></div>
        <label className="upload-zone">
          <FileSpreadsheet size={28} />
          <strong>Выберите Excel или CSV</strong>
          <span>Подойдут `.xlsx`, `.xls`, `.csv`. Нужны колонки `username` и `message`.</span>
          <input type="file" accept=".csv,.xlsx,.xls" onChange={upload} />
        </label>
        <div className="format-help">
          <strong>Пример таблицы</strong>
          <code>username | message</code>
          <span>anna123 | Привет, Анна!</span>
          <span>alex777 | Добрый день!</span>
          <p>Можно также назвать колонки: `ник` и `сообщение`.</p>
        </div>
        <div className="tabs">{[['shared', 'Один текст всем'], ['blocks', 'Разные тексты'], ['csv', 'Вставить CSV'], ['file', 'Загруженный файл']].map(([id, label]) => <button key={id} className={mode === id ? 'active' : ''} onClick={() => setMode(id)}>{label}</button>)}</div>
        {mode === 'shared' && <><p className="mode-note">Вставьте ники построчно, а ниже напишите одно сообщение для всех.</p><label>Ники<textarea value={names} onChange={e => setNames(e.target.value)} spellCheck={false} /></label><label>Сообщение для всех<textarea className="large" value={message} onChange={e => setMessage(e.target.value)} /></label></>}
        {mode === 'blocks' && <><p className="mode-note">Каждый блок: первая строка - ник, ниже текст. Между блоками поставьте `---`.</p><label>Блоки через ---<textarea className="large" value={blocks} onChange={e => setBlocks(e.target.value)} spellCheck={false} /></label></>}
        {mode === 'csv' && <><p className="mode-note">Вставьте CSV с заголовками `username,message` или `ник,сообщение`.</p><label>CSV<textarea className="large" value={csv} onChange={e => setCsv(e.target.value)} spellCheck={false} /></label></>}
        {mode === 'file' && <div className="file-summary"><strong>{fileName || 'Файл еще не выбран'}</strong><span>{fileRows.length ? `Распознано строк: ${fileRows.length}` : 'Выберите файл выше, затем проверьте предпросмотр.'}</span></div>}
        {error && <div className="error">{error}</div>}
      </div>
      <div className="panel">
        <div className="section-head compact"><h2>Предпросмотр: {rows.length}</h2>{skippedCount > 0 && <span className="warn-text">Пропущено или объединено дублей: {skippedCount}</span>}</div>
        <div className="preview-list">{rows.slice(0, 80).map((row, index) => <MessagePreview key={`${row.username}-${index}`} item={{ instagram_username: row.username, message_text: row.message }} />)}</div>
        {!rows.length && <div className="empty-state"><p>Пока нечего добавлять. Загрузите файл или вставьте ники и сообщения слева.</p></div>}
        {rows.length > 80 && <p className="muted preview-note">Показаны первые 80 сообщений. В очередь добавятся все {rows.length}.</p>}
        <button className="primary full" onClick={() => onImport(rows)} disabled={!rows.length}>Добавить в очередь</button>
      </div>
    </div>
  );
}

function SettingsPage({ campaign, account, actions }) {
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
    <div className="two-col">
      <AccountCard account={account} actions={actions} />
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
    </div>
  );
}

function HistoryPage({ events }) {
  return <EventList events={events || []} full />;
}

function App() {
  const [active, setActive] = useState('home');
  const [state, setState] = useState({ messages: [], events: [], stats: {}, workerState: {} });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function refresh() {
    try { setState(await client.dashboard()); setError(''); } catch (err) { setError(IS_TAURI ? String(err) : `${err.message}. Backend не отвечает.`); }
  }
  useEffect(() => { refresh(); const timer = setInterval(refresh, 2000); return () => clearInterval(timer); }, []);
  async function run(action, successMessage = '') {
    try {
      setNotice('');
      await action();
      await refresh();
      if (successMessage) setNotice(successMessage);
    } catch (err) {
      setError(err.message || String(err));
      await refresh();
    }
  }
  const actions = {
    start: () => run(client.startWorker), pause: () => run(client.pauseWorker), stop: () => run(client.stopWorker),
    connect: () => run(client.connectAccount), confirm: username => run(() => client.confirmAccount(username)),
    retryFailed: () => run(client.retryFailed), retryMessage: id => run(() => client.retryMessage(id)),
    skipMessage: id => run(() => client.skipMessage(id)), deleteMessage: id => run(() => client.deleteMessage(id)),
    saveCampaign: form => run(() => client.saveCampaign(form), 'Настройки сохранены')
  };
  async function onImport(rows) {
    const inserted = await client.importRows(rows);
    setError('');
    setNotice(inserted === rows.length ? `Добавлено в очередь: ${inserted}` : `Добавлено ${inserted} из ${rows.length}. Дубли или пустые строки пропущены.`);
    await refresh();
  }
  return (
    <Shell active={active} setActive={setActive} state={state}>
      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" aria-live="polite">{notice}</div>}
      {active === 'home' && <Home state={state} actions={actions} go={setActive} />}
      {active === 'contacts' && <Contacts messages={state.messages || []} actions={actions} />}
      {active === 'import' && <ImportPage onImport={onImport} error={error} />}
      {active === 'history' && <HistoryPage events={state.events} />}
      {active === 'settings' && <SettingsPage campaign={state.campaign} account={state.account} actions={actions} />}
    </Shell>
  );
}

createRoot(document.getElementById('root')).render(<App />);
