import React, { useMemo, useRef, useState } from 'react';
import { Eye, Pencil, Save, Trash2, X } from 'lucide-react';

const MAX_TEXT_LENGTH = 800;
const SOFT_TEXT_LENGTH = 400;
const MIN_TEXT_LENGTH = 10;
const LINK_PATTERN = /(^|[\s([{<])((https?:\/\/|www\.)\S+|([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#]\S*)?)/i;
const STATUS_OPTIONS = [
  ['active', 'Активный'],
  ['draft', 'Черновик'],
  ['archived', 'Архив']
];
const VARIABLES = [
  ['{ник_комментатора}', 'Ник комментатора'],
  ['{имя_комментатора}', 'Имя комментатора'],
  ['{комментарий}', 'Сам комментарий'],
  ['{ник_автора_рилса}', 'Ник автора рилса'],
  ['{имя_автора_рилса}', 'Имя автора рилса']
];

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <div className="modal-head"><h2>{title}</h2><button onClick={onClose} aria-label="Закрыть"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

function VisualField({ label, children }) {
  return <label className="visual-field"><span>{label}</span>{children}</label>;
}

export function FirstMessagePage({ library, actions }) {
  const emptyForm = { id: '', name: '', text: '', status: 'active' };
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [error, setError] = useState('');
  const textareaRef = useRef(null);
  const validation = useMemo(() => validateMessage(form), [form]);

  function updateForm(patch) {
    setForm(current => ({ ...current, ...patch }));
    if (error) setError('');
  }

  function insertVariable(variable) {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? form.text.length;
    const end = textarea?.selectionEnd ?? form.text.length;
    const nextText = `${form.text.slice(0, start)}${variable}${form.text.slice(end)}`;
    updateForm({ text: nextText });
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(start + variable.length, start + variable.length);
    });
  }

  async function saveCurrent() {
    const nextValidation = validateMessage(form);
    if (nextValidation.errors.length) {
      setError(nextValidation.errors[0]);
      return;
    }
    const ok = await actions.saveFirstMessage({
      id: form.id || makeId('msg'),
      name: form.name.trim(),
      text: form.text.trim(),
      status: form.status
    });
    if (ok) {
      setForm(emptyForm);
      setEditing(null);
    }
  }

  function startEdit(message) {
    setEditing(message);
    setViewing(null);
    setForm({
      id: message.id,
      name: message.name,
      text: message.text,
      status: message.status || 'active'
    });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await actions.deleteFirstMessage(deleting.id);
    if (ok) setDeleting(null);
  }

  return (
    <section className="visual-page first-message-page">
      <div className="first-message-layout">
        <div className="visual-card message-editor-card">
          <h1>{editing ? 'Изменить первое сообщение' : 'Новое первое сообщение'}</h1>
          <div className="message-editor-grid">
            <VisualField label="Название текста">
              <input value={form.name} onChange={event => updateForm({ name: event.target.value })} placeholder="Например: Лид-магнит" />
            </VisualField>
            <VisualField label="Статус">
              <select value={form.status} onChange={event => updateForm({ status: event.target.value })}>
                {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </VisualField>
          </div>
          <div className="variable-row">
            {VARIABLES.map(([value, label]) => <button type="button" key={value} onClick={() => insertVariable(value)}>{label}</button>)}
          </div>
          <VisualField label="Текст сообщения">
            <textarea
              ref={textareaRef}
              className={validation.tooLong ? 'message-textarea over-limit' : 'message-textarea'}
              value={form.text}
              onChange={event => updateForm({ text: event.target.value })}
              placeholder="Напишите сообщение. Переменные вставляются как обычный текст в фигурных скобках."
            />
          </VisualField>
          <MessageChecks validation={validation} />
          {form.text.length > MAX_TEXT_LENGTH && <OverLimitText text={form.text} />}
          {error && <div className="error">{error}</div>}
          <div className="message-editor-actions">
            {editing && <button onClick={() => { setEditing(null); setForm(emptyForm); }}>Отмена</button>}
            <button className="primary" onClick={saveCurrent} disabled={validation.errors.length > 0}><Save size={16} />Сохранить</button>
          </div>
        </div>
        <PhonePreview text={form.text} />
      </div>

      <div className="visual-card table-card">
        <h1>Доступные первые сообщения</h1>
        <div className="pill-table first-message-table">
          <span>Название</span><span>Текст сообщения</span><span>Статус</span><span>Отправлено раз</span><span></span><span></span><span></span>
          {(library.firstMessages || []).map(message => (
            <React.Fragment key={message.id}>
              <strong>{message.name}</strong>
              <strong>{message.text}</strong>
              <strong>
                {statusLabel(message.status)}
                {message.postgresSyncStatus === 'pending' && <small className="sync-pending" title={message.postgresSyncError || ''}>Сохранено локально</small>}
              </strong>
              <strong>{message.sentCount || 0}</strong>
              <button onClick={() => setViewing(message)} aria-label={`Посмотреть ${message.name}`}><Eye size={20} /></button>
              <button onClick={() => startEdit(message)}><Pencil size={16} />Изменить</button>
              <button className="danger-button" onClick={() => setDeleting(message)} aria-label={`Удалить ${message.name}`}><Trash2 size={16} /></button>
            </React.Fragment>
          ))}
        </div>
        {!(library.firstMessages || []).length && <p className="muted">Пока нет сохраненных первых сообщений.</p>}
      </div>

      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewing(null)}>
          <PhonePreview text={viewing.text} compact />
        </Modal>
      )}
      {deleting && (
        <Modal title="Удалить первое сообщение?" onClose={() => setDeleting(null)}>
          <p className="modal-note">Сообщение "{deleting.name}" исчезнет из списка шаблонов.</p>
          <div className="modal-actions">
            <button onClick={() => setDeleting(null)}>Отмена</button>
            <button className="primary danger-button" onClick={confirmDelete}>Удалить</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function MessageChecks({ validation }) {
  return (
    <div className="message-checks">
      <span className={validation.tooLong ? 'bad' : validation.warnLong ? 'warn' : 'ok'}>
        {validation.length} / {MAX_TEXT_LENGTH} символов
      </span>
      {validation.warnLong && !validation.tooLong && <span className="warn">Текст лучше сократить: после 400 символов сообщение читается хуже.</span>}
      {validation.tooLong && <span className="bad">Символы после 800 выделены красным. Сократите текст перед сохранением.</span>}
      {validation.hasLinks && <span className="bad">Нельзя отправлять ссылки в первом сообщении. Высокий риск бана аккаунта.</span>}
      {validation.tooShort && <span className="warn">Текст слишком короткий для нормального первого касания.</span>}
    </div>
  );
}

function OverLimitText({ text }) {
  return (
    <div className="over-limit-preview" aria-label="Символы после лимита">
      <span>{text.slice(0, MAX_TEXT_LENGTH)}</span><mark>{text.slice(MAX_TEXT_LENGTH)}</mark>
    </div>
  );
}

function PhonePreview({ text, compact = false }) {
  return (
    <div className={compact ? 'phone-preview compact' : 'phone-preview'}>
      <div className="phone-frame">
        <div className="phone-top"><span></span><strong>Instagram</strong><span></span></div>
        <div className="phone-chat">
          <div className="message-bubble">{text.trim() || 'Здесь будет предпросмотр первого сообщения'}</div>
        </div>
      </div>
    </div>
  );
}

function validateMessage(form) {
  const text = String(form.text || '');
  const trimmed = text.trim();
  const hasLinks = LINK_PATTERN.test(text);
  const errors = [];
  if (!String(form.name || '').trim()) errors.push('Введите название сообщения');
  if (!trimmed) errors.push('Введите текст сообщения');
  if (trimmed && trimmed.length < MIN_TEXT_LENGTH) errors.push('Текст слишком короткий');
  if (text.length > MAX_TEXT_LENGTH) errors.push('Текст длиннее 800 символов. Сократите его перед сохранением');
  if (hasLinks) errors.push('Нельзя отправлять ссылки в первом сообщении. Высокий риск бана аккаунта');
  return {
    errors,
    length: text.length,
    hasLinks,
    tooLong: text.length > MAX_TEXT_LENGTH,
    warnLong: text.length > SOFT_TEXT_LENGTH,
    tooShort: Boolean(trimmed && trimmed.length < MIN_TEXT_LENGTH)
  };
}

function statusLabel(value) {
  return STATUS_OPTIONS.find(([status]) => status === value)?.[1] || 'Активный';
}
