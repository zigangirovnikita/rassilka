import React, { useState } from 'react';
import {
  AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Database, Loader2,
  Mail, Play, Send, Settings, Square, Pause
} from 'lucide-react';

export const NAV = [
  ['home', 'Главная', Play],
  ['bases', 'Сбор базы', Database],
  ['firstMessage', 'Первое сообщение', Mail],
  ['mailing', 'Рассылка', Send],
  ['settings', 'Настройки', Settings]
];
export const STATUS_LABELS = { waiting: 'Ждет', scheduled: 'Запланировано', processing: 'В работе', success: 'Отправлено', failed: 'Ошибка', skipped: 'Пропущено', cancelled: 'Отменено', connected: 'Подключен', disconnected: 'Не подключен' };
export const WORKER_LABELS = { idle: 'Остановлена', running: 'В работе', waiting: 'Ждет интервал', paused: 'На паузе', stopping: 'Останавливается', error: 'Ошибка' };
const MAILING_LABELS = { queued: 'Готова к продолжению', running: 'Рассылка идет', paused: 'На паузе', completed: 'Завершена', failed: 'Ошибка', stopped: 'Остановлена' };

export function StatusBadge({ status }) {
  const Icon = ['success', 'connected'].includes(status) ? CheckCircle2 : status === 'processing' ? Loader2 : ['failed', 'disconnected'].includes(status) ? AlertCircle : Clock3;
  return <span className={`badge ${status}`}><Icon size={14} />{STATUS_LABELS[status] || status}</span>;
}

export function StatCard({ label, value }) {
  return <div className="stat-card"><strong>{value}</strong><span>{label}</span></div>;
}

export function Shell({ active, setActive, state, library, actions, children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const worker = state.workerState || {};
  const profiles = library?.instagramProfiles || [];
  const activeProfile = profiles.find(profile => profile.id === library?.activeInstagramProfileId) || profiles[0] || null;
  const activeProfileData = activeProfile ? library?.profileData?.[activeProfile.id] : null;
  const mailingQueue = activeProfileData?.mailingQueue || [];
  const currentMailing = mailingQueue.find(item => ['running', 'paused', 'queued'].includes(item.status)) || mailingQueue[0] || null;
  const account = activeProfile?.username ? `@${activeProfile.username}` : state.account?.connected ? `@${state.account.username}` : '@instagram';
  const profileId = activeProfile?.id || state.account?.instagramProfileId;
  const connected = activeProfile ? activeProfile.connected : Boolean(state.account?.connected);
  const canPauseMailing = currentMailing?.status === 'running';
  const canStopMailing = ['running', 'paused', 'queued'].includes(currentMailing?.status);
  return (
    <div className={collapsed ? 'app-shell nav-collapsed' : 'app-shell'}>
      <aside>
        <div className="brand">Рассылка</div>
        <button className="collapse-nav" onClick={() => setCollapsed(value => !value)} title={collapsed ? 'Развернуть меню' : 'Свернуть меню'} aria-label={collapsed ? 'Развернуть меню' : 'Свернуть меню'}>
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          <span>{collapsed ? 'Развернуть' : 'Свернуть'}</span>
        </button>
        {NAV.map(([id, label, Icon]) => (
          <button key={id} className={active === id ? 'nav active' : 'nav'} onClick={() => setActive(id)} title={label}><Icon size={18} /><span>{label}</span></button>
        ))}
      </aside>
      <main>
        <div className="topbar visual-topbar">
          <div className="run-card">
            <div className="run-status">
              <span>Текущая рассылка</span>
              <strong>{currentMailing ? MAILING_LABELS[currentMailing.status] || currentMailing.status : WORKER_LABELS[worker.status] || 'Рассылка остановлена'}</strong>
            </div>
            <button onClick={() => currentMailing ? actions?.pauseMailing(currentMailing.id) : actions?.pause()} disabled={currentMailing ? !canPauseMailing : !worker.canPause}><Pause size={16} />Пауза</button>
            <button onClick={() => currentMailing ? actions?.stopMailing(currentMailing.id) : actions?.stop()} disabled={currentMailing ? !canStopMailing : !worker.canStop}><Square size={16} />Завершить</button>
          </div>
          <div className="account-card">
            <div className="account-meta">
              <strong>{account}</strong>
              <span>{connected ? 'Аккаунт подключен' : 'Аккаунт не подключен'}</span>
            </div>
            <div className="account-actions">
              <button className={connected ? 'session active' : 'session'} onClick={actions?.connect}>
                {connected ? 'Сессия активна' : 'Подключить'}
              </button>
              <button className="switch-account" onClick={() => setAccountMenuOpen(open => !open)}>Переключиться</button>
            </div>
            {accountMenuOpen && (
              <div className="account-menu">
                {profiles.map(profile => (
                  <button key={profile.id} className={profile.id === activeProfile?.id ? 'active' : ''} onClick={() => { actions?.switchInstagramProfile(profile.id); setAccountMenuOpen(false); }}>
                    <strong>@{profile.username}</strong>
                    <span>{profile.connected ? 'Подключен' : 'Не подключен'}</span>
                  </button>
                ))}
                <button className="add-account" onClick={() => { actions?.addInstagramProfile(); setAccountMenuOpen(false); }}>Добавить аккаунт</button>
              </div>
            )}
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}

export function EventList({ events, full = false }) {
  return (
    <div className="panel">
      <h2>{full ? 'История действий' : 'Последние действия'}</h2>
      {events.length
        ? <div className="events">{events.map(event => <div className={`event ${event.level}`} key={event.id}><span>{formatTime(event.createdAt)}</span><strong>{humanEventMessage(event.message)}</strong></div>)}</div>
        : <div className="empty-state"><p>Здесь появятся запуски, отправленные сообщения и ошибки.</p></div>}
    </div>
  );
}

export function MessagePreview({ item }) {
  return <div className="preview-card"><strong>@{item.instagram_username}</strong><p>{item.message_text}</p></div>;
}

export function formatTime(value) {
  const seconds = Number(value);
  const date = Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return value || '-';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function humanEventMessage(value) {
  const message = String(value || '').trim();
  const baseStarted = message.match(/^Сбор базы "(.+)" отправлен в N8N$/i);
  if (baseStarted) return `Сбор базы "${baseStarted[1]}" начался`;
  const profileSent = message.match(/^Тест профиля @([^ ]+) отправлен в N8N$/i);
  if (profileSent) return `Проверка профиля @${profileSent[1]} завершена`;
  const profileStart = message.match(/^Тест профиля @([^:]+): запуск$/i);
  if (profileStart) return `Проверка профиля @${profileStart[1]} началась`;
  if (/^Meta Webhook подтвержден$/i.test(message)) return 'Подключение Instagram подтверждено';
  if (/^Meta Webhook:/i.test(message)) return 'Не удалось подтвердить подключение Instagram';
  if (/^Meta API: данные заполнены$/i.test(message)) return 'Подключение Instagram настроено';
  if (/^Meta API: не заполнено/i.test(message)) return 'Нужно заполнить данные подключения Instagram';
  if (/^Apify: токен заполнен$/i.test(message)) return 'Ключ для сбора баз сохранен';
  if (/^Apify: укажите API Token$/i.test(message)) return 'Укажите ключ для сбора баз';
  if (/^.+: получено webhook-событие$/i.test(message)) return 'Получено новое событие по подключению';
  if (/^Сообщение #\d+: waiting$/i.test(message)) return 'Сообщение возвращено в очередь';
  if (/^Сообщение #\d+: skipped$/i.test(message)) return 'Сообщение пропущено';
  if (/^Сообщение #\d+: failed$/i.test(message)) return 'Сообщение не отправилось';
  if (/^Сообщение #\d+: success$/i.test(message)) return 'Сообщение отправлено';
  if (/^Сообщение #\d+ удалено$/i.test(message)) return 'Сообщение удалено из очереди';
  return message
    .replace(/\bN8N\b/gi, 'сервис')
    .replace(/\bwebhook\b/gi, 'подключение')
    .replace(/\bHTTP\s+\d+\b/gi, 'ошибка подключения')
    .replace(/#[0-9]+/g, '')
    .trim();
}
