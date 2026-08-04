function cleanUsername(value) {
  return String(value || '')
    .trim()
    .replace(/^@/, '')
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .split(/[/?#]/)[0]
    .trim();
}

function readField(row, names) {
  const normalized = Object.fromEntries(
    Object.entries(row).map(([key, value]) => [String(key).trim().toLowerCase(), value])
  );
  return names.map(name => normalized[name]).find(value => value !== undefined && value !== null) || '';
}

function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current.trim());
  return cells;
}

export function parseTextRows(text, defaultMessage) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [rawUsername, ...messageParts] = parseCsvLine(line);
      return {
        username: cleanUsername(rawUsername),
        message: messageParts.join(',').trim() || defaultMessage
      };
    })
    .filter(row => row.username && row.message);
}

export async function parseImportFile(fileName, buffer) {
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const XLSX = require('xlsx');
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    return normalizeObjectRows(rows);
  }

  const text = buffer.toString('utf8');
  const lines = text.split(/\r?\n/).filter(Boolean);
  const first = parseCsvLine(lines[0] || '');
  const hasHeader = first.some(cell => ['username', 'instagram_username', 'nick', 'nickname', 'ник', 'message', 'message_text', 'text', 'сообщение'].includes(cell.trim().toLowerCase()));
  if (!hasHeader) return parseTextRows(text, '');

  const headers = first.map(cell => cell.trim().toLowerCase());
  return lines.slice(1)
    .map(line => {
      const cells = parseCsvLine(line);
      const item = Object.fromEntries(headers.map((header, index) => [header, cells[index] || '']));
      return normalizeObjectRow(item);
    })
    .filter(Boolean);
}

function normalizeObjectRows(rows) {
  return rows.map(normalizeObjectRow).filter(Boolean);
}

function normalizeObjectRow(row) {
  const username = cleanUsername(readField(row, ['username', 'instagram_username', 'nick', 'nickname', 'ник']));
  const message = String(readField(row, ['message', 'message_text', 'text', 'сообщение'])).trim();
  if (!username || !message) return null;
  return { username, message };
}
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
