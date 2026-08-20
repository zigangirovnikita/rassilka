import React, { useEffect, useState } from 'react';
import { Eye, LoaderCircle, Play, Save, X } from 'lucide-react';
import { MailingOverview } from './homeStatus.jsx';
import { ManualBaseImport } from './manualBaseImport.jsx';
import { EventList } from './ui.jsx';

const MAX_COMMENTERS_LIMIT = 9999;
const COMMENTER_COLUMNS = [
  ['username', 'Ник в Instagram'],
  ['fullName', 'Имя профиля'],
  ['profileUrl', 'Профиль'],
  ['commentText', 'Комментарий'],
  ['commentCreatedAt', 'Дата комментария'],
  ['commentLikeCount', 'Лайков'],
  ['isPrivate', 'Профиль закрыт'],
  ['isVerified', 'Профиль подтвержден'],
  ['sourceAuthorUsername', 'Автор рилса'],
  ['sourceUrl', 'Рилс'],
  ['contactStatus', 'Статус контакта'],
  ['sendStatus', 'Статус сообщения'],
  ['replyStatus', 'Ответ'],
  ['leadStatus', 'Заявка'],
  ['paymentStatus', 'Оплата']
];

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function VisualField({ label, children }) {
  return <label className="visual-field"><span>{label}</span>{children}</label>;
}

export function SelectField({ label, value, onChange, options }) {
  return (
    <VisualField label={label}>
      <select value={value} onChange={event => onChange(event.target.value)}>
        {options.map(option => <option key={option[0]} value={option[0]}>{option[1]}</option>)}
      </select>
    </VisualField>
  );
}

export function Modal({ title, onClose, children, wide = false }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className={wide ? 'modal modal-wide' : 'modal'}>
        <div className="modal-head"><h2>{title}</h2><button onClick={onClose} aria-label="Закрыть"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

export function HomePage({ state, library, actions }) {
  const sent = state.stats?.success || 0;
  const replied = state.stats?.replied || 0;
  const conversion = sent ? `${Math.round((replied / sent) * 1000) / 10}%` : '0%';
  const total = state.messages?.length || state.stats?.total || 0;
  return (
    <section className="visual-page home-grid">
      <div className="metrics-row">
        <div className="metric"><span>Отправлено сообщений всего</span><strong>{sent}</strong></div>
        <div className="metric"><span>Ответили на рассылку всего</span><strong>{replied}</strong></div>
        <div className="metric"><span>Конверсия в ответ</span><strong>{conversion}</strong></div>
        <div className="metric"><span>В базе контактов всего</span><strong>{total}</strong></div>
      </div>
      <MailingOverview library={library} campaign={state.campaign} />
      <div className="visual-card recent-card">
        <div className="section-title-row">
          <h1>Последние Действия</h1>
        </div>
        <EventList events={state.events?.slice(0, 6) || []} />
      </div>
    </section>
  );
}

export function BaseCollectionPage({ library, actions }) {
  const [form, setForm] = useState({ reelUrl: '', name: '', limitMode: 'all', commentersLimit: 100 });
  const [formError, setFormError] = useState('');
  const [pendingBase, setPendingBase] = useState(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  function updateForm(patch) {
    setForm(current => ({ ...current, ...patch }));
    if (formError) setFormError('');
  }
  function prepareLaunch() {
    const normalizedForm = normalizeBaseForm(form);
    const commentersLimit = form.limitMode === 'all' ? MAX_COMMENTERS_LIMIT : Math.min(Number(form.commentersLimit), MAX_COMMENTERS_LIMIT);
    if (!normalizedForm.name.trim()) {
      setFormError('Введите название базы.');
      return;
    }
    if (!isInstagramReelUrl(normalizedForm.reelUrl)) {
      setFormError('Вставьте корректную ссылку на рилс. В ссылке должен быть код после /reel/.');
      return;
    }
    if (form.limitMode === 'number' && (!Number.isFinite(commentersLimit) || commentersLimit < 1)) {
      setFormError('Укажите количество комментаторов больше 0.');
      return;
    }
    setFormError('');
    const base = {
      id: makeId('base'),
      name: normalizedForm.name.trim(),
      author: '@instagram',
      reelUrl: normalizedForm.reelUrl.trim(),
      commentersLimit,
      limitMode: form.limitMode,
      status: 'collecting',
      collected: 0,
      launchedAt: new Date().toISOString()
    };
    setPendingBase(base);
  }
  async function confirmLaunch() {
    if (!pendingBase) return;
    const base = pendingBase;
    setSaving(true);
    setPendingBase(null);
    const result = await actions.createCommenterBase(base);
    if (result?.ok) {
      setForm({ reelUrl: '', name: '', limitMode: 'all', commentersLimit: 100 });
    } else {
      setFormError(result?.error || 'Не удалось отправить заявку в N8N. Проверьте данные или попробуйте еще раз.');
    }
    setSaving(false);
  }
  return (
    <section className="visual-page">
      <div className="two-input-row base-entry">
        <VisualField label="Введите название базы">
          <input value={form.name} onChange={e => updateForm({ name: e.target.value })} placeholder="Поле для ввода названия" />
        </VisualField>
        <VisualField label="Вставьте ссылку на рилс (по 1 за раз)">
          <input value={form.reelUrl} onChange={e => updateForm({ reelUrl: e.target.value })} placeholder="https://instagram.com/reel/..." />
        </VisualField>
        <VisualField label="Сколько собрать">
          <div className="limit-control">
            <div className="segmented-control" role="group" aria-label="Режим количества комментаторов">
              <button type="button" className={form.limitMode === 'all' ? 'active' : ''} onClick={() => updateForm({ limitMode: 'all' })}>Все</button>
              <button type="button" className={form.limitMode === 'number' ? 'active' : ''} onClick={() => updateForm({ limitMode: 'number' })}>Число</button>
            </div>
            {form.limitMode === 'number' && (
              <input
                type="number"
                min="1"
                max={MAX_COMMENTERS_LIMIT}
                step="1"
                value={form.commentersLimit}
                onChange={e => updateForm({ commentersLimit: e.target.value })}
                placeholder="100"
              />
            )}
          </div>
        </VisualField>
        <button className="round-save" onClick={prepareLaunch} disabled={saving}>
          <Save size={16} />Запустить
        </button>
      </div>
      {formError && <div className="error">{formError}</div>}
      <div className="base-secondary-actions">
        <ManualBaseImport actions={actions} />
        <span>Для готового списка ников сбор через Reels не запускается.</span>
      </div>
      <div className="visual-card table-card">
        <h1>Доступные базы комментаторов</h1>
        <div className="pill-table base-table">
          <span>Название</span><span>Источник</span><span>Ссылка на рилс</span><span>Ников собрано</span><span></span>
          {library.bases.map(base => (
            <React.Fragment key={base.id}>
              <strong>{base.name}</strong>
              <strong>{base.sourceType === 'manual' ? 'Своя база' : base.status === 'collecting' ? <LoadingValue label="Автор определяется" /> : base.author}</strong>
              <strong>{base.reelUrl || '—'}</strong>
              <strong>{renderCollected(base)}</strong>
              <button onClick={() => setPreview(base)} aria-label={`Посмотреть базу ${base.name}`}><Eye size={20} /></button>
            </React.Fragment>
          ))}
        </div>
      </div>
      {pendingBase && (
        <ConfirmBaseModal
          base={pendingBase}
          saving={saving}
          onClose={() => saving ? null : setPendingBase(null)}
          onConfirm={confirmLaunch}
        />
      )}
      {preview && <BasePreview base={preview} actions={actions} onClose={() => setPreview(null)} />}
    </section>
  );
}

function normalizeBaseForm(form) {
  const name = String(form.name || '').trim();
  const reelUrl = String(form.reelUrl || '').trim();
  if (isInstagramReelUrl(name) && reelUrl && !isInstagramReelUrl(reelUrl)) {
    return { ...form, name: reelUrl, reelUrl: name };
  }
  return { ...form, name, reelUrl };
}

function isInstagramReelUrl(value) {
  return /^https?:\/\/(www\.)?instagram\.com\/reel\/[^/?#\s]+\/?([?#].*)?$/i.test(String(value || '').trim());
}

function ConfirmBaseModal({ base, saving, onClose, onConfirm }) {
  return (
    <Modal title="Запустить сбор базы?" onClose={onClose}>
      <div className="confirm-summary">
        <span>Название базы</span><strong>{base.name}</strong>
        <span>Ссылка на рилс</span><strong>{base.reelUrl}</strong>
        <span>Сколько собрать</span><strong>{base.limitMode === 'all' ? 'Собрать всех' : base.commentersLimit}</strong>
        <span>Статус после запуска</span><strong>База собирается</strong>
      </div>
      <div className="modal-actions">
        <button onClick={onClose} disabled={saving}>Отмена</button>
        <button className="primary" onClick={onConfirm} disabled={saving}>
          {saving ? 'Отправка' : 'Подтвердить и отправить'}
        </button>
      </div>
    </Modal>
  );
}

function LoadingValue({ label }) {
  return <span className="loading-value"><LoaderCircle size={15} />{label}</span>;
}

function renderCollected(base) {
  if (base.status === 'collecting') return <LoadingValue label="Собирается" />;
  if (base.status === 'failed') return <span className="status-error">Ошибка сбора</span>;
  return Number(base.collected || 0);
}

function BasePreview({ base, actions, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(base.status === 'ready');
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    if (base.status !== 'ready') return undefined;
    setLoading(true);
    actions.listBaseCommenters(base.id)
      .then(result => {
        if (!cancelled) setRows(result.commenters || []);
      })
      .catch(err => {
        if (!cancelled) setError(err.message || String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [base.id, base.status]);
  return (
    <Modal title={`База: ${base.name}`} onClose={onClose}>
      {base.status === 'collecting' && <p className="modal-note">База еще собирается. Комментаторы появятся после статуса ready в Postgres.</p>}
      {base.status === 'failed' && <p className="modal-note">{base.error || 'Сбор базы завершился ошибкой. Повторите запуск после проверки подключения сбора баз.'}</p>}
      {loading && <p className="modal-note">Загружаю комментаторов из Postgres...</p>}
      {error && <div className="error">{error}</div>}
      {base.status === 'ready' && !loading && !rows.length && !error && <p className="modal-note">В этой базе пока нет комментаторов.</p>}
      {!!rows.length && <CommentersTable rows={rows} fallbackReelUrl={base.reelUrl} manual={base.sourceType === 'manual'} />}
    </Modal>
  );
}

function CommentersTable({ rows, fallbackReelUrl, manual }) {
  if (manual) return <ManualCommentersTable rows={rows} />;
  return (
    <div className="commenters-table-wrap">
      <table className="commenters-table">
        <thead>
          <tr>{COMMENTER_COLUMNS.map(([, label]) => <th key={label}>{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id || row.username}>
              <td><strong>{row.username || '-'}</strong></td>
              <td>{row.fullName || '-'}</td>
              <td>{renderLink(row.profileUrl, 'Открыть профиль')}</td>
              <td className="wide-text">{row.commentText || '-'}</td>
              <td>{formatDate(row.commentCreatedAt)}</td>
              <td>{Number(row.commentLikeCount || 0)}</td>
              <td>{yesNo(row.isPrivate)}</td>
              <td>{yesNo(row.isVerified)}</td>
              <td>{row.sourceAuthorUsername || '@instagram'}</td>
              <td>{renderLink(row.sourceUrl || fallbackReelUrl, 'Открыть рилс')}</td>
              <td>{statusLabel('contact', row.contactStatus)}</td>
              <td>{statusLabel('send', row.sendStatus)}</td>
              <td>{statusLabel('reply', row.replyStatus)}</td>
              <td>{statusLabel('lead', row.leadStatus)}</td>
              <td>{statusLabel('payment', row.paymentStatus)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ManualCommentersTable({ rows }) {
  return (
    <div className="commenters-table-wrap">
      <table className="commenters-table">
        <thead><tr><th>Ник в Instagram</th><th>Профиль</th><th>Статус контакта</th><th>Статус сообщения</th><th>Ответ</th><th>Заявка</th><th>Оплата</th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id || row.username}>
              <td><strong>{row.username || '-'}</strong></td>
              <td>{renderLink(row.profileUrl, 'Открыть профиль')}</td>
              <td>{statusLabel('contact', row.contactStatus)}</td>
              <td>{statusLabel('send', row.sendStatus)}</td>
              <td>{statusLabel('reply', row.replyStatus)}</td>
              <td>{statusLabel('lead', row.leadStatus)}</td>
              <td>{statusLabel('payment', row.paymentStatus)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderLink(url, label) {
  if (!url) return '-';
  return <a href={url} target="_blank" rel="noreferrer">{label}</a>;
}

function yesNo(value) {
  return value ? 'Да' : 'Нет';
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function statusLabel(type, value) {
  const status = String(value || '').toLowerCase();
  const labels = {
    contact: {
      new: 'Новый',
      queued: 'В рассылке',
      contacted: 'Контакт был',
      archived: 'Архив'
    },
    send: {
      not_queued: 'Не добавлен',
      queued: 'В очереди',
      waiting: 'В очереди',
      sent: 'Отправлено',
      success: 'Отправлено',
      failed: 'Ошибка',
      skipped: 'Пропущено'
    },
    reply: {
      no_reply: 'Не ответил',
      none: 'Не ответил',
      replied: 'Ответил',
      reply: 'Ответил',
      yes: 'Ответил'
    },
    lead: {
      none: 'Не заявка',
      no_lead: 'Не заявка',
      lead: 'Заявка',
      yes: 'Заявка'
    },
    payment: {
      none: 'Нет оплаты',
      no_payment: 'Нет оплаты',
      paid: 'Оплата',
      payment: 'Оплата',
      yes: 'Оплата'
    }
  };
  return labels[type]?.[status] || value || '-';
}
