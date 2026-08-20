import React from 'react';

function minutesFor(item, campaign) {
  const remaining = Number(item.remainingCount ?? Math.max(0, (item.totalCount || 0) - (item.sentCount || 0)));
  const min = Number(campaign?.min_interval_minutes || 15);
  const max = Number(campaign?.max_interval_minutes || 40);
  return Math.max(0, Math.round(remaining * ((min + max) / 2)));
}

function formatDuration(minutes) {
  if (!minutes) return '0 минут';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [];
  if (days) parts.push(`${days} д`);
  if (hours) parts.push(`${hours} ч`);
  if (mins || !parts.length) parts.push(`${mins} мин`);
  return parts.join(' ');
}

function formatFinish(minutes) {
  if (!minutes) return '-';
  const date = new Date(Date.now() + minutes * 60 * 1000);
  return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function mailingName(item) {
  if (!item) return '-';
  return item.name || `${item.baseName || '-'} / ${item.firstMessageName || '-'}`;
}

function enrich(item, library) {
  if (!item) return null;
  const base = library.bases?.find(candidate => candidate.id === item.baseId || candidate.name === item.baseName);
  const totalCount = Number(item.totalCount ?? base?.collected ?? 0);
  const sentCount = Number(item.sentCount || 0);
  return { ...item, totalCount, sentCount, remainingCount: Math.max(0, totalCount - sentCount) };
}

export function MailingOverview({ library, campaign }) {
  const queue = (library.mailingQueue || []).map(item => enrich(item, library));
  const current = queue[0];
  const next = queue[1];
  const currentMinutes = minutesFor(current || {}, campaign);
  const nextMinutes = minutesFor(next || {}, campaign);
  return (
    <div className="home-mailings">
      <div className="home-mailing-card">
        <h2>Текущая рассылка</h2>
        {current ? (
          <div className="home-mailing-grid">
            <span>Имя рассылки</span><strong>{mailingName(current)}</strong>
            <span>Отправлено сообщений</span><strong>{current.sentCount}</strong>
            <span>Осталось сообщений</span><strong>{current.remainingCount}</strong>
            <span>Примерное завершение</span><strong>{formatFinish(currentMinutes)}</strong>
          </div>
        ) : <p className="muted">Сейчас активной рассылки нет.</p>}
      </div>
      <div className="home-mailing-card">
        <h2>Следующая рассылка</h2>
        {next ? (
          <div className="home-mailing-grid">
            <span>Название</span><strong>{mailingName(next)}</strong>
            <span>Количество сообщений</span><strong>{next.totalCount}</strong>
            <span>Примерное время отправки</span><strong>{formatDuration(nextMinutes)}</strong>
          </div>
        ) : <p className="muted">Следующей рассылки пока нет.</p>}
      </div>
    </div>
  );
}
