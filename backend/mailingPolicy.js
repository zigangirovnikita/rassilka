const LINK_PATTERN = /(^|[\s([{<])((https?:\/\/|www\.)\S+|([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#]\S*)?)/i;

export const MAILING_LIMITS = Object.freeze({
  maxDaily: 100,
  maxHourly: 20,
  minInterval: 1,
  maxInterval: 10,
  defaultHourly: 20,
  defaultMinInterval: 1,
  defaultMaxInterval: 10,
  defaultScheduleStart: '08:00',
  defaultScheduleEnd: '22:00'
});

export function normalizeMailingSettings(input = {}) {
  const minInterval = clampInteger(input.minIntervalMinutes ?? input.min_interval_minutes, 1, 10, 1);
  const maxInterval = clampInteger(input.maxIntervalMinutes ?? input.max_interval_minutes, minInterval, 10, 10);
  return {
    dailyLimit: clampInteger(input.dailyLimit ?? input.daily_limit, 1, 100, 100),
    hourlyLimit: clampInteger(input.hourlyLimit ?? input.hourly_limit, 1, 20, 20),
    minIntervalMinutes: minInterval,
    maxIntervalMinutes: Math.max(minInterval, maxInterval),
    scheduleStart: MAILING_LIMITS.defaultScheduleStart,
    scheduleEnd: MAILING_LIMITS.defaultScheduleEnd
  };
}

export function validateGeneratedMessage(text) {
  const message = String(text || '').trim();
  if (!message) return { ok: false, error: 'Сервис адаптации не вернул текст сообщения' };
  if (message.length > 500) return { ok: false, error: 'Сообщение длиннее 500 символов' };
  if (LINK_PATTERN.test(message)) return { ok: false, error: 'Сообщение содержит ссылку' };
  return { ok: true, message };
}

export function isInsideMoscowSchedule(start, end, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const hour = Number(parts.find(part => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find(part => part.type === 'minute')?.value || 0);
  const current = hour * 60 + minute;
  const startMinutes = timeToMinutes(start, 8 * 60);
  const endMinutes = timeToMinutes(end, 22 * 60);
  if (startMinutes <= endMinutes) return current >= startMinutes && current <= endMinutes;
  return current >= startMinutes || current <= endMinutes;
}

export function randomIntervalMs(minMinutes, maxMinutes, random = Math.random) {
  const settings = normalizeMailingSettings({ minIntervalMinutes: minMinutes, maxIntervalMinutes: maxMinutes });
  const span = settings.maxIntervalMinutes - settings.minIntervalMinutes;
  return Math.round((settings.minIntervalMinutes + random() * span) * 60_000);
}

function clampInteger(value, min, max, fallback) {
  const number = Math.trunc(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function validTime(value, fallback) {
  const text = String(value || '').trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : fallback;
}

function timeToMinutes(value, fallback) {
  const text = validTime(value, '');
  if (!text) return fallback;
  const [hour, minute] = text.split(':').map(Number);
  return hour * 60 + minute;
}
