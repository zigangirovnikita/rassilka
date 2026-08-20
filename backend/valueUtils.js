export function draftStatus(values) {
  return values.some(value => String(value || '').trim()) ? 'needs_check' : 'not_configured';
}

export function stringValue(value, fallback) {
  const text = String(value || '').trim();
  return text || fallback;
}

export function positiveInteger(value, fallback) {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

export function nonNegativeInteger(value, fallback) {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function timeValue(value, fallback) {
  const text = String(value || '').trim();
  return /^\d{2}:\d{2}$/.test(text) ? text : fallback;
}
