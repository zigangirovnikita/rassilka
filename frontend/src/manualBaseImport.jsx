import React, { useState } from 'react';
import { FileUp, LoaderCircle, X } from 'lucide-react';
import { parseUsernameFile, parseUsernameText } from './importUtils.js';

export function ManualBaseImport({ actions }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [fileName, setFileName] = useState('');
  const [usernamesText, setUsernamesText] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  function close() {
    if (saving) return;
    setOpen(false);
    setName('');
    setFileName('');
    setUsernamesText('');
    setResult(null);
    setError('');
  }

  async function selectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setReading(true);
    setError('');
    try {
      const parsed = await parseUsernameFile(file);
      setFileName(file.name);
      setUsernamesText('');
      setResult(parsed);
      if (!parsed.usernames.length) setError('В файле не найдено корректных Instagram-ников.');
    } catch (err) {
      setResult(null);
      setError(err.message || 'Не удалось прочитать файл.');
    } finally {
      setReading(false);
    }
  }

  function updateUsernamesText(value) {
    setUsernamesText(value);
    setFileName('');
    setResult(value.trim() ? parseUsernameText(value) : null);
    setError('');
  }

  async function submit() {
    if (!name.trim()) return setError('Введите название базы.');
    if (!result?.usernames?.length) return setError('Выберите файл с Instagram-никами.');
    setSaving(true);
    setError('');
    const response = await actions.importManualBase({ name: name.trim(), usernames: result.usernames });
    setSaving(false);
    if (response?.ok) close();
    else setError(response?.error || 'Не удалось загрузить базу.');
  }

  return (
    <>
      <button type="button" className="manual-base-trigger" onClick={() => setOpen(true)}>
        <FileUp size={17} /> Загрузить свою базу ников
      </button>
      {open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal manual-base-modal">
            <div className="modal-head">
              <h2>Загрузить свою базу</h2>
              <button type="button" onClick={close} aria-label="Закрыть"><X size={18} /></button>
            </div>
            <label className="visual-field">
              <span>Название базы</span>
              <input value={name} onChange={event => { setName(event.target.value); setError(''); }} placeholder="Например: Участники вебинара" />
            </label>
            <label className="visual-field">
              <span>Вставьте ники вручную</span>
              <textarea
                className="manual-usernames-textarea"
                value={usernamesText}
                onChange={event => updateUsernamesText(event.target.value)}
                placeholder={'@username\nhttps://instagram.com/username2/\nusername3'}
              />
            </label>
            <div className="manual-import-divider"><span>или загрузите файл</span></div>
            <label className="manual-file-picker">
              <input type="file" accept=".txt,.csv,.xlsx,.xls" onChange={selectFile} />
              <FileUp size={18} />
              <span>{reading ? 'Читаю файл…' : fileName || 'Выбрать TXT, CSV или Excel'}</span>
            </label>
            {result?.usernames?.length > 0 && (
              <div className="manual-import-summary">
                <strong>Найдено уникальных ников: {result.usernames.length}</strong>
                {(result.duplicateCount > 0 || result.invalidCount > 0) && (
                  <span>Пропущено: повторов — {result.duplicateCount}, некорректных строк — {result.invalidCount}</span>
                )}
                <span>Пример: {result.usernames.slice(0, 5).map(username => `@${username}`).join(', ')}</span>
              </div>
            )}
            <p className="modal-note">Вставляйте по одному нику на строку. Подойдут ники с @ и ссылки на Instagram-профили.</p>
            {error && <div className="error">{error}</div>}
            <div className="modal-actions">
              <button type="button" onClick={close} disabled={saving}>Отмена</button>
              <button type="button" className="primary" onClick={submit} disabled={saving || reading || !result?.usernames?.length}>
                {saving ? <><LoaderCircle size={16} /> Загружаю</> : 'Создать готовую базу'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
