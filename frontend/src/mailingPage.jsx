import React, { useEffect, useMemo, useState } from 'react';
import { Check, Eye, LoaderCircle, Pause, Play, RotateCcw, Send, Square, XCircle } from 'lucide-react';
import { Modal, SelectField, VisualField } from './workspacePages.jsx';

const UNIQUE_MODES = [
  ['partial', 'Частично уникальный текст'],
  ['full', 'Полностью уникальный текст']
];

export function MailingPage({ state, library, actions }) {
  const campaign = state.campaign || {};
  const draft = library.mailingDraft || {};
  const [confirming, setConfirming] = useState(false);
  const [reviewing, setReviewing] = useState(null);
  const [formError, setFormError] = useState('');
  const [launching, setLaunching] = useState(false);
  const [form, setForm] = useState(() => initialForm(campaign, draft));

  useEffect(() => {
    setForm(current => ({ ...initialForm(campaign, draft), baseId: current.baseId, firstMessageId: current.firstMessageId, uniqueness: current.uniqueness }));
  }, [campaign.daily_limit, campaign.hourly_limit, campaign.min_interval_minutes, campaign.max_interval_minutes, campaign.schedule_start, campaign.schedule_end]);

  const bases = useMemo(() => (library.bases || []).filter(base => base.status === 'ready').map(base => [base.id, base.name]), [library.bases]);
  const messages = useMemo(() => (library.firstMessages || []).filter(message => message.status === 'active').map(message => [message.id, message.name]), [library.firstMessages]);
  const selectedBase = (library.bases || []).find(base => base.id === form.baseId);
  const selectedMessage = (library.firstMessages || []).find(message => message.id === form.firstMessageId);
  const uniqueness = UNIQUE_MODES.find(([id]) => id === form.uniqueness)?.[1] || '-';

  function saveDraft(patch) {
    const next = { ...form, ...patch };
    setForm(next);
    setFormError('');
    actions.saveLibrary({ mailingDraft: { ...draft, baseId: next.baseId, firstMessageId: next.firstMessageId, uniqueness: next.uniqueness } });
  }

  function validate() {
    if (!state.account?.connected) return 'Сначала подключите выбранный Instagram аккаунт.';
    if (!selectedBase) return 'Выберите готовую базу.';
    if (!selectedMessage) return 'Выберите активное первое сообщение.';
    if (form.dailyLimit < 1 || form.dailyLimit > 100) return 'Дневной лимит должен быть от 1 до 100.';
    if (form.hourlyLimit < 1 || form.hourlyLimit > 20) return 'Часовой лимит должен быть от 1 до 20.';
    if (form.minIntervalMinutes < 1 || form.minIntervalMinutes > 10) return 'Минимальный интервал должен быть от 1 до 10 минут.';
    if (form.maxIntervalMinutes < form.minIntervalMinutes || form.maxIntervalMinutes > 10) return 'Максимальный интервал должен быть не меньше минимального и не больше 10 минут.';
    return '';
  }

  function prepareLaunch() {
    const error = validate();
    if (error) return setFormError(error);
    setConfirming(true);
  }

  async function confirmLaunch() {
    setLaunching(true);
    const ok = await actions.startMailing({
      ...form,
      baseId: selectedBase.id,
      baseName: selectedBase.name,
      firstMessageId: selectedMessage.id,
      sendMode: 'all'
    });
    setLaunching(false);
    if (ok) setConfirming(false);
  }

  async function saveSettings() {
    const error = validateSettings(form);
    if (error) return setFormError(error);
    await actions.saveCampaign(form);
  }

  return (
    <section className="visual-page mailing-layout">
      <div className="queue-card">
        <h2>Настройки очереди</h2>
        <NumberSetting label="Лимит в день" value={form.dailyLimit} min={1} max={100} onChange={dailyLimit => saveDraft({ dailyLimit })} />
        <NumberSetting label="Лимит за 60 минут" value={form.hourlyLimit} min={1} max={20} onChange={hourlyLimit => saveDraft({ hourlyLimit })} />
        <NumberSetting label="Интервал минимум" value={form.minIntervalMinutes} min={1} max={10} suffix="мин" onChange={minIntervalMinutes => saveDraft({ minIntervalMinutes })} />
        <NumberSetting label="Интервал максимум" value={form.maxIntervalMinutes} min={1} max={10} suffix="мин" onChange={maxIntervalMinutes => saveDraft({ maxIntervalMinutes })} />
        <div className="queue-row"><span>Начало работы</span><strong>08:00 МСК</strong></div>
        <div className="queue-row"><span>Окончание работы</span><strong>22:00 МСК</strong></div>
        <button onClick={saveSettings}>Сохранить настройки</button>
      </div>

      <div className="safety-copy">
        <h2>Правила запуска</h2>
        <ol>
          <li>Работа ведется по московскому времени с {form.scheduleStart} до {form.scheduleEnd}.</li>
          <li>Не более {form.hourlyLimit} сообщений за последние 60 минут и {form.dailyLimit} в сутки.</li>
          <li>Повтор одного username исключается только внутри текущей рассылки.</li>
          <li>Сначала сообщения генерируются и проверяются вручную. Реальная отправка по умолчанию выключена.</li>
        </ol>
      </div>

      <div className="mailing-selects">
        <SelectField label="Выбрать готовую базу" value={form.baseId || ''} onChange={baseId => saveDraft({ baseId })} options={withPlaceholder(bases, 'Выберите базу')} />
        <SelectField label="Выбрать первое сообщение" value={form.firstMessageId || ''} onChange={firstMessageId => saveDraft({ firstMessageId })} options={withPlaceholder(messages, 'Выберите сообщение')} />
        <SelectField label="Степень уникальности" value={form.uniqueness} onChange={value => saveDraft({ uniqueness: value })} options={UNIQUE_MODES} />
        <button className="primary launch-mailing" onClick={prepareLaunch} disabled={launching}><Play size={16} />Подготовить сообщения</button>
      </div>
      {formError && <div className="error" role="alert">{formError}</div>}
      <p className="modal-note">Подготовка открывает профили, делает скриншоты и получает адаптированные тексты. Отправка в Instagram не запускается.</p>

      <div className="visual-card mailing-queue">
        <h2>Очередь рассылок</h2>
        {(library.mailingQueue || []).length
          ? <div className="queued-mailings">{library.mailingQueue.map(item => (
            <MailingQueueItem key={item.id} item={item} actions={actions} onReview={() => setReviewing(item)} />
          ))}</div>
          : <p className="muted">Подготовленные рассылки появятся здесь.</p>}
      </div>

      {confirming && <ConfirmMailingModal form={form} baseName={selectedBase?.name} messageName={selectedMessage?.name} uniqueness={uniqueness} launching={launching} onClose={() => setConfirming(false)} onConfirm={confirmLaunch} />}
      {reviewing && <MailingReviewModal mailing={reviewing} actions={actions} realSendEnabled={Boolean(library.mailingCapabilities?.realSendEnabled)} onClose={() => setReviewing(null)} />}
    </section>
  );
}

function MailingQueueItem({ item, actions, onReview }) {
  const canRun = ['queued', 'paused', 'failed', 'stopped'].includes(item.status);
  return (
    <div className="queued-mailing">
      <strong>{item.baseName}</strong>
      <span>{item.firstMessageName}</span>
      <span>{mailingStatusLabel(item.status)}</span>
      <span>{Number(item.checkedCount || 0)} / {Number(item.totalCount || 0)}</span>
      <span>Готово: {Number(item.readyCount || 0)}</span>
      <span>Ошибки: {Number(item.failedCount || 0)}</span>
      <div className="mailing-actions">
        <button onClick={onReview} aria-label={`Проверить сообщения рассылки ${item.baseName}`}><Eye size={16} /></button>
        {canRun && <button onClick={() => actions.runMailing(item.id)} aria-label="Продолжить подготовку"><RotateCcw size={15} /></button>}
        {item.status === 'running' && <button onClick={() => actions.pauseMailing(item.id)} aria-label="Пауза"><Pause size={15} /></button>}
        {['queued', 'running', 'paused'].includes(item.status) && <button onClick={() => actions.stopMailing(item.id)} aria-label="Остановить"><Square size={15} /></button>}
      </div>
      {item.lastError && <small>{item.lastError}</small>}
    </div>
  );
}

function MailingReviewModal({ mailing, actions, realSendEnabled, onClose }) {
  const [recipients, setRecipients] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true);
    try {
      const result = await actions.listMailingRecipients(mailing.id);
      setRecipients(result.recipients || []);
      setDrafts(Object.fromEntries((result.recipients || []).map(item => [item.id, item.effectiveMessageText || ''])));
      setError('');
    } catch (loadError) {
      setError(loadError.message || String(loadError));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [mailing.id]);

  async function act(input) {
    const ok = await actions.reviewMailingRecipient({ mailingId: mailing.id, ...input });
    if (ok) await load();
  }
  const approved = recipients.filter(item => item.reviewStatus === 'approved').length;
  return (
    <Modal title={`Проверка сообщений: ${mailing.baseName}`} onClose={onClose} wide>
      <div className="review-toolbar">
        <span>Получателей: <strong>{recipients.length}</strong></span>
        <span>Подтверждено: <strong>{approved}</strong></span>
        <button onClick={() => act({ action: 'approve_all' })} disabled={loading || !recipients.some(item => item.status === 'ready_to_send')}><Check size={16} />Подтвердить все готовые</button>
        <button className="primary" onClick={() => actions.sendMailing(mailing.id)} disabled={!realSendEnabled || approved === 0} title={!realSendEnabled ? 'Реальная отправка отключена безопасным флагом' : ''}><Send size={16} />Начать отправку</button>
      </div>
      {!realSendEnabled && <div className="safe-send-lock">Реальная отправка выключена. Сообщения можно проверять, редактировать и подтверждать без риска отправки.</div>}
      {loading && <div className="review-loading"><LoaderCircle size={18} />Загружаю получателей</div>}
      {error && <div className="error" role="alert">{error}</div>}
      {!loading && <div className="recipient-review-list">
        {recipients.map(recipient => (
          <article className={`recipient-review ${recipient.reviewStatus || 'pending'}`} key={recipient.id}>
            <div className="recipient-review-head"><strong>@{recipient.username}</strong><span>{recipientStatusLabel(recipient)}</span></div>
            {recipient.commentText && <p className="recipient-comment">Комментарий: {recipient.commentText}</p>}
            <VisualField label="Итоговое первое сообщение">
              <textarea value={drafts[recipient.id] || ''} disabled={recipient.status !== 'ready_to_send'} onChange={event => setDrafts(current => ({ ...current, [recipient.id]: event.target.value }))} />
            </VisualField>
            {(recipient.error || recipient.generationError) && <p className="recipient-error">{recipient.error || recipient.generationError}</p>}
            <div className="recipient-review-actions">
              {recipient.status === 'ready_to_send' && <button onClick={() => act({ action: 'edit', recipientId: recipient.id, messageText: drafts[recipient.id] })}>Сохранить текст</button>}
              {recipient.status === 'ready_to_send' && recipient.reviewStatus !== 'approved' && <button className="primary" onClick={() => act({ action: 'approve', recipientId: recipient.id })}><Check size={15} />Подтвердить</button>}
              {recipient.reviewStatus === 'approved' && <span className="review-approved"><Check size={15} />Подтверждено</span>}
              {recipient.status !== 'sent' && <button onClick={() => act({ action: 'exclude', recipientId: recipient.id })}><XCircle size={15} />Исключить</button>}
              {recipient.status === 'failed' && <button onClick={() => act({ action: 'retry', recipientId: recipient.id })}><RotateCcw size={15} />Повторить генерацию</button>}
            </div>
          </article>
        ))}
      </div>}
    </Modal>
  );
}

function ConfirmMailingModal({ form, baseName, messageName, uniqueness, launching, onClose, onConfirm }) {
  return <Modal title="Подтвердите подготовку сообщений" onClose={onClose}>
    <div className="confirm-summary">
      <span>База</span><strong>{baseName}</strong><span>Первое сообщение</span><strong>{messageName}</strong>
      <span>Уникальность</span><strong>{uniqueness}</strong><span>Лимиты</span><strong>{form.hourlyLimit} в час, {form.dailyLimit} в сутки</strong>
      <span>Интервал</span><strong>{form.minIntervalMinutes}–{form.maxIntervalMinutes} минут</strong><span>Рабочее время</span><strong>{form.scheduleStart}–{form.scheduleEnd} МСК</strong>
      <span>Следующий шаг</span><strong>Ручная проверка каждого сообщения</strong>
    </div>
    <div className="modal-actions"><button onClick={onClose} disabled={launching}>Отмена</button><button className="primary" onClick={onConfirm} disabled={launching}>{launching ? 'Подготовка' : 'Начать подготовку'}</button></div>
  </Modal>;
}

function NumberSetting({ label, value, min, max, suffix, onChange }) {
  return <div className="queue-row"><span>{label}</span><div className="number-setting"><input type="number" min={min} max={max} value={value} onChange={event => onChange(Number(event.target.value))} />{suffix && <small>{suffix}</small>}</div></div>;
}

function initialForm(campaign, draft) {
  return {
    dailyLimit: Number(campaign.daily_limit || 100), hourlyLimit: Number(campaign.hourly_limit || 20),
    minIntervalMinutes: Number(campaign.min_interval_minutes || 1), maxIntervalMinutes: Number(campaign.max_interval_minutes || 10),
    scheduleStart: '08:00', scheduleEnd: '22:00',
    baseId: draft.baseId || '', firstMessageId: draft.firstMessageId || '', uniqueness: draft.uniqueness || 'partial'
  };
}

function validateSettings(form) {
  if (form.dailyLimit < 1 || form.dailyLimit > 100) return 'Дневной лимит должен быть от 1 до 100.';
  if (form.hourlyLimit < 1 || form.hourlyLimit > 20) return 'Часовой лимит должен быть от 1 до 20.';
  if (form.minIntervalMinutes < 1 || form.maxIntervalMinutes > 10 || form.maxIntervalMinutes < form.minIntervalMinutes) return 'Интервал должен быть от 1 до 10 минут.';
  return '';
}

function withPlaceholder(options, label) { return [['', label], ...options]; }
function mailingStatusLabel(status) { return ({ queued: 'В очереди', running: 'Подготовка', paused: 'Пауза', completed: 'Готово к проверке', failed: 'Ошибка', stopped: 'Остановлена' })[status] || status || '-'; }
function recipientStatusLabel(item) { return ({ approved: 'Подтверждено', excluded: 'Исключено' })[item.reviewStatus] || ({ queued: 'Ожидает', checking: 'Проверяется', ready_to_send: 'Нужна проверка', skipped: 'Пропущено', failed: 'Ошибка', sent: 'Отправлено' })[item.status] || item.status; }
