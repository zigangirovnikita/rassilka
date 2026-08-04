import React from 'react';
import {
  AlertCircle, CheckCircle2, Clock3, Database, History, Loader2, Play,
  Settings, Upload
} from 'lucide-react';

export const NAV = [['home', 'Главная', Play], ['contacts', 'Очередь', Database], ['import', 'Импорт', Upload], ['history', 'История', History], ['settings', 'Настройки', Settings]];
export const STATUS_LABELS = { waiting: 'Ждет', scheduled: 'Запланировано', processing: 'В работе', success: 'Отправлено', failed: 'Ошибка', skipped: 'Пропущено', cancelled: 'Отменено', connected: 'Подключен', disconnected: 'Не подключен' };
export const WORKER_LABELS = { idle: 'Остановлен', running: 'В работе', waiting: 'Ждет интервал', paused: 'Пауза', stopping: 'Останавливается', error: 'Ошибка' };

export function StatusBadge({ status }) {
  const Icon = ['success', 'connected'].includes(status) ? CheckCircle2 : status === 'processing' ? Loader2 : ['failed', 'disconnected'].includes(status) ? AlertCircle : Clock3;
  return <span className={`badge ${status}`}><Icon size={14} />{STATUS_LABELS[status] || status}</span>;
}

export function StatCard({ label, value }) {
  return <div className="stat-card"><strong>{value}</strong><span>{label}</span></div>;
}

export function Shell({ active, setActive, state, children }) {
  const account = state.account?.connected ? `@${state.account.username}` : 'Instagram не подключен';
  return (
    <div className="app-shell">
      <aside>
        <div className="brand">Instagram Agent</div>
        {NAV.map(([id, label, Icon]) => (
          <button key={id} className={active === id ? 'nav active' : 'nav'} onClick={() => setActive(id)}><Icon size={18} />{label}</button>
        ))}
      </aside>
      <main>
        <div className="topbar">
          <div><strong>{account}</strong><span>{WORKER_LABELS[state.workerState?.status] || 'Остановлен'} · {state.workerState?.step || 'Ожидает'}</span></div>
          <div className="top-counts"><span>Очередь: {state.stats?.waiting || 0}</span><span>Сегодня: {state.stats?.sentToday || 0}/{state.campaign?.daily_limit || 100}</span></div>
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
        ? <div className="events">{events.map(event => <div className={`event ${event.level}`} key={event.id}><span>{formatTime(event.createdAt)}</span><strong>{event.message}</strong></div>)}</div>
        : <div className="empty-state"><p>Здесь появятся запуски, отправленные сообщения и ошибки.</p></div>}
    </div>
  );
}

export function MessagePreview({ item }) {
  return <div className="preview-card"><strong>@{item.instagram_username}</strong><p>{item.message_text}</p></div>;
}

export function formatTime(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return value || '-';
  return new Date(seconds * 1000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}
