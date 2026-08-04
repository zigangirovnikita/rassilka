import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseImportFile, parseTextRows } from '../backend/importer.js';
import { initDatabase } from '../backend/storage.js';
import {
  createDefaultCampaign, deleteMessage, getDashboard, importRows, retryFailed, saveCampaign,
  updateMessageStatus
} from '../backend/services.js';
import { dedupeRows, parseBlocks, parseCsvText } from '../frontend/src/importUtils.js';

const rows = parseTextRows('@anna,"Привет, Анна"\nhttps://www.instagram.com/alex/,Добрый день', '');
if (rows.length !== 2) throw new Error('Импорт текста не распознал строки');
if (rows[0].username !== 'anna') throw new Error('Ник anna распознан неверно');
if (rows[1].username !== 'alex') throw new Error('Instagram URL распознан неверно');

const csvRows = parseCsvText('Username,Message\nUserCase,"Привет"', '');
if (csvRows[0]?.username !== 'UserCase') throw new Error('CSV заголовки с регистром не распознаны');

const russianCsvRows = parseCsvText('ник,сообщение\nmasha,"Привет"', '');
if (russianCsvRows[0]?.username !== 'masha') throw new Error('CSV русские заголовки не распознаны во frontend');

const backendRussianRows = await parseImportFile('import.csv', Buffer.from('ник,сообщение\nivan,"Добрый день"', 'utf8'));
if (backendRussianRows[0]?.username !== 'ivan') throw new Error('CSV русские заголовки не распознаны в backend');

const blockRows = parseBlocks('@one\r\nПривет\r\n---\r\n@two\r\nДобрый день');
if (blockRows.length !== 2) throw new Error('CRLF блоки не распознаны');

const unique = dedupeRows([{ username: 'Anna', message: 'A' }, { username: 'anna', message: 'A' }]);
if (unique.length !== 1) throw new Error('Дедупликация импорта не работает');

const tempDir = mkdtempSync(join(tmpdir(), 'instagram-agent-check-'));
try {
  const db = initDatabase(join(tempDir, 'agent.sqlite'));
  createDefaultCampaign(db);
  const inserted = importRows(db, [
    { username: 'anna', message: 'Привет' },
    { username: 'anna', message: 'Привет' }
  ]);
  if (inserted !== 1) throw new Error('Backend импорт не пропустил дубль');
  const dashboard = getDashboard(db);
  if (!dashboard.workerState?.canStart) throw new Error('Dashboard не вернул workerState.canStart');
  if (!dashboard.nextMessage) throw new Error('Dashboard не вернул nextMessage');
  if (dashboard.stats.sentToday !== 0) throw new Error('Dashboard не вернул stats.sentToday');

  const saved = saveCampaign(db, {
    name: 'Новая рассылка',
    dailyLimit: 12,
    minIntervalMinutes: 3,
    maxIntervalMinutes: 7,
    scheduleStart: '10:15',
    scheduleEnd: '18:45'
  });
  if (saved.name !== 'Новая рассылка' || saved.daily_limit !== 12 || saved.schedule_start !== '10:15') {
    throw new Error('saveCampaign не сохранил настройки кампании');
  }

  updateMessageStatus(db, dashboard.nextMessage.id, 'skipped', 'test');
  if (getDashboard(db).stats.waiting !== 0) throw new Error('skipMessage не обновил статистику');
  updateMessageStatus(db, dashboard.nextMessage.id, 'failed', 'test');
  retryFailed(db);
  if (getDashboard(db).stats.waiting !== 1) throw new Error('retryFailed не вернул сообщение в очередь');
  deleteMessage(db, dashboard.nextMessage.id);
  if (getDashboard(db).messages.length !== 0) throw new Error('deleteMessage не удалил сообщение');

  const state = db.prepare('SELECT status FROM worker_state WHERE id = 1').get();
  if (!state) throw new Error('worker_state не создан');
  const eventCount = db.prepare('SELECT COUNT(*) AS count FROM event_logs').get().count;
  if (eventCount < 4) throw new Error('event_logs не пишутся');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

await import('../backend/storage.js');
await import('../automation/instagramWorker.js');

console.log('Checks passed');
