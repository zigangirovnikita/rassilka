import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseImportFile, parseTextRows } from '../backend/importer.js';
import { initDatabase } from '../backend/storage.js';
import {
  createDefaultCampaign, createInstagramProfile, deleteMessage, getDashboard, importRows, retryFailed, saveCampaign,
  updateMessageStatus
} from '../backend/services.js';
import { isInsideMoscowSchedule, normalizeMailingSettings, validateGeneratedMessage } from '../backend/mailingPolicy.js';
import { reviewMailingRecipient } from '../backend/mailingReview.js';
import { saveFirstMessage } from '../backend/firstMessages.js';
import { dedupeRows, parseBlocks, parseCsvText, parseUsernameFile, parseUsernameText } from '../frontend/src/importUtils.js';
import { buildMessageAdapterPayload } from '../automation/mailingDryRunWorker.js';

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

const usernameFile = new File(['ник\n@anna\nhttps://instagram.com/alex/\nanna\nbad username'], 'base.csv', { type: 'text/csv' });
const usernameImport = await parseUsernameFile(usernameFile);
if (usernameImport.usernames.join(',') !== 'anna,alex' || usernameImport.duplicateCount !== 1 || usernameImport.invalidCount !== 1) {
  throw new Error('Импорт своей базы неверно обработал ники, ссылки или повторы');
}

const pastedUsernames = parseUsernameText('@anna\nhttps://instagram.com/alex/\nanna;bad username');
if (pastedUsernames.usernames.join(',') !== 'anna,alex' || pastedUsernames.duplicateCount !== 1 || pastedUsernames.invalidCount !== 1) {
  throw new Error('Ручной ввод своей базы неверно обработал ники, ссылки или повторы');
}

const adapterPayload = buildMessageAdapterPayload(
  { workspaceId: 'workspace' },
  'profile',
  {
    mailingId: 'mailing', recipientId: 'recipient', baseId: 'base', baseName: 'База',
    templateId: 'template', templateName: 'Первое сообщение', templateText: 'Здравствуйте',
    sendMode: 'all', uniqueness: 'partial', username: 'anna', commentText: 'Комментарий',
    profileUrl: 'https://instagram.com/anna/', rawJson: '{"visibleTextSample":"DOM"}'
  },
  Buffer.from('screenshot')
);
if ('profile' in adapterPayload || 'raw' in adapterPayload.commenter || 'profile_url' in adapterPayload.commenter) {
  throw new Error('Payload адаптации всё ещё содержит DOM или лишние данные профиля');
}

const tempDir = mkdtempSync(join(tmpdir(), 'instagram-agent-check-'));
try {
  const db = initDatabase(join(tempDir, 'agent.sqlite'));
  const account = createInstagramProfile(db, tempDir);
  createDefaultCampaign(db, account.instagramProfileId);
  const inserted = importRows(db, [
    { username: 'anna', message: 'Привет' },
    { username: 'anna', message: 'Привет' }
  ], account.instagramProfileId);
  if (inserted !== 1) throw new Error('Backend импорт не пропустил дубль');
  const dashboard = getDashboard(db, account.instagramProfileId);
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
  }, account.instagramProfileId);
  if (saved.name !== 'Новая рассылка' || saved.daily_limit !== 12 || saved.schedule_start !== '08:00' || saved.schedule_end !== '22:00') {
    throw new Error('saveCampaign не сохранил настройки кампании');
  }
  const clamped = saveCampaign(db, {
    dailyLimit: 500,
    hourlyLimit: 80,
    minIntervalMinutes: 0,
    maxIntervalMinutes: 99,
    scheduleStart: '08:00',
    scheduleEnd: '22:00'
  }, account.instagramProfileId);
  if (clamped.daily_limit !== 100 || clamped.hourly_limit !== 20 || clamped.min_interval_minutes !== 1 || clamped.max_interval_minutes !== 10) {
    throw new Error('Безопасные лимиты рассылки не применились');
  }
  const policy = normalizeMailingSettings({ dailyLimit: 101, hourlyLimit: 21, minIntervalMinutes: 2, maxIntervalMinutes: 1 });
  if (policy.dailyLimit !== 100 || policy.hourlyLimit !== 20 || policy.maxIntervalMinutes !== 2) throw new Error('Mailing policy вернул неверные лимиты');
  if (!validateGeneratedMessage('Нормальное первое сообщение без ссылки').ok) throw new Error('Безопасное сообщение отклонено');
  if (validateGeneratedMessage('Посмотрите example.com').ok) throw new Error('Ссылка в сгенерированном сообщении не заблокирована');
  if (typeof isInsideMoscowSchedule('08:00', '22:00', new Date('2026-08-19T09:00:00Z')) !== 'boolean') throw new Error('Проверка московского расписания не работает');

  const secondAccount = createInstagramProfile(db, tempDir);
  const identity = db.prepare('SELECT workspace_id AS workspaceId FROM app_identity WHERE id = 1').get();
  const now = new Date().toISOString();
  for (const key of ['FIRST_MESSAGES_PGPASSWORD', 'PGPASSWORD', 'POSTGRES_PASSWORD', 'DB_PASSWORD']) delete process.env[key];
  process.env.RASSILKA_FIRST_MESSAGES_ENV = join(tempDir, 'missing-first-message-writer.env');
  const savedLocal = await saveFirstMessage(db, {
    id: 'local-only', name: 'Локальный шаблон', text: 'Сообщение сохраняется даже без Postgres', status: 'active'
  }, account.instagramProfileId);
  if (savedLocal?.postgresSyncStatus !== 'pending') throw new Error('Локальный шаблон не сохранился при недоступном Postgres');
  const insertTemplate = db.prepare(`
    INSERT INTO first_message_templates
      (workspace_id, instagram_profile_id, template_id, name, text, status, created_at, updated_at)
    VALUES (?, ?, 'shared-id', 'Тест', 'Безопасное тестовое сообщение', 'active', ?, ?)
  `);
  insertTemplate.run(identity.workspaceId, account.instagramProfileId, now, now);
  insertTemplate.run(identity.workspaceId, secondAccount.instagramProfileId, now, now);
  db.prepare(`
    INSERT INTO mailings
      (workspace_id, instagram_profile_id, mailing_id, base_id, base_name,
       first_message_template_id, first_message_name, first_message_text,
       send_mode, uniqueness, daily_limit, schedule_start, schedule_end,
       status, total_count, created_at, updated_at)
    VALUES (?, ?, 'review-mailing', 'base', 'База', 'shared-id', 'Тест',
      'Безопасное тестовое сообщение', 'all', 'partial', 10, '08:00', '22:00',
      'completed', 1, ?, ?)
  `).run(identity.workspaceId, account.instagramProfileId, now, now);
  db.prepare(`
    INSERT INTO mailing_recipients
      (workspace_id, instagram_profile_id, mailing_id, recipient_id, base_id,
       username, profile_url, status, generated_message_text, generation_status,
       created_at, updated_at)
    VALUES (?, ?, 'review-mailing', 'review-recipient', 'base', 'anna',
      'https://instagram.com/anna/', 'ready_to_send', 'Первое безопасное сообщение',
      'generated', ?, ?)
  `).run(identity.workspaceId, account.instagramProfileId, now, now);
  reviewMailingRecipient(db, account.instagramProfileId, {
    mailingId: 'review-mailing', recipientId: 'review-recipient', action: 'edit', messageText: 'Отредактированное безопасное сообщение'
  });
  reviewMailingRecipient(db, account.instagramProfileId, {
    mailingId: 'review-mailing', recipientId: 'review-recipient', action: 'approve'
  });
  const reviewed = db.prepare("SELECT review_status AS reviewStatus, send_status AS sendStatus FROM mailing_recipients WHERE recipient_id = 'review-recipient'").get();
  if (reviewed.reviewStatus !== 'approved' || reviewed.sendStatus !== 'approved') throw new Error('Ручное подтверждение сообщения не сохранилось');

  updateMessageStatus(db, dashboard.nextMessage.id, 'skipped', 'test', account.instagramProfileId);
  if (getDashboard(db, account.instagramProfileId).stats.waiting !== 0) throw new Error('skipMessage не обновил статистику');
  updateMessageStatus(db, dashboard.nextMessage.id, 'failed', 'test', account.instagramProfileId);
  retryFailed(db, account.instagramProfileId);
  if (getDashboard(db, account.instagramProfileId).stats.waiting !== 1) throw new Error('retryFailed не вернул сообщение в очередь');
  deleteMessage(db, dashboard.nextMessage.id, account.instagramProfileId);
  if (getDashboard(db, account.instagramProfileId).messages.length !== 0) throw new Error('deleteMessage не удалил сообщение');

  const state = db.prepare('SELECT status FROM worker_state WHERE instagram_profile_id = ?').get(account.instagramProfileId);
  if (!state) throw new Error('worker_state не создан');
  const eventCount = db.prepare('SELECT COUNT(*) AS count FROM event_logs').get().count;
  if (eventCount < 4) throw new Error('event_logs не пишутся');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

await import('../backend/storage.js');
await import('../automation/instagramWorker.js');

console.log('Checks passed');
