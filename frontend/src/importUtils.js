export function cleanUsername(value) {
  return String(value || '')
    .trim()
    .replace(/^@/, '')
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .split(/[/?#]/)[0]
    .trim();
}

export function parseCsvLine(line) {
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

export function parseSharedMessage(usernamesText, message) {
  return usernamesText
    .split(/\r?\n/)
    .map(cleanUsername)
    .filter(Boolean)
    .map(username => ({ username, message: message.trim() }))
    .filter(row => row.message);
}

export function parseBlocks(text) {
  return text
    .split(/\r?\n-{3,}\r?\n/g)
    .map(block => block.trim())
    .filter(Boolean)
    .map(block => {
      const [firstLine, ...messageLines] = block.split(/\r?\n/);
      return {
        username: cleanUsername(firstLine),
        message: messageLines.join('\n').trim()
      };
    })
    .filter(row => row.username && row.message);
}

export function parseCsvText(text, defaultMessage = '') {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const headers = parseCsvLine(lines[0] || '').map(cell => cell.trim().toLowerCase());
  const hasHeader = headers.some(cell => ['username', 'instagram_username', 'message', 'message_text', 'ник', 'сообщение'].includes(cell));
  if (hasHeader) {
    return lines.slice(1).map(line => {
      const cells = parseCsvLine(line);
      const row = Object.fromEntries(headers.map((header, index) => [header, cells[index] || '']));
      return normalizeObjectRow(row);
    }).filter(Boolean);
  }
  return lines.map(line => {
    const [rawUsername, ...messageParts] = parseCsvLine(line);
    return {
      username: cleanUsername(rawUsername),
      message: messageParts.join(',').trim() || defaultMessage.trim()
    };
  }).filter(row => row.username && row.message);
}

export async function parseFileRows(file) {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { defval: '' }).map(normalizeObjectRow).filter(Boolean);
  }
  return parseCsvText(new TextDecoder().decode(buffer));
}

const USERNAME_HEADERS = new Set([
  'username', 'instagram_username', 'instagram', 'nick', 'nickname', 'ник', 'логин', 'аккаунт', 'профиль'
]);

export async function parseUsernameFile(file) {
  const lowerName = String(file?.name || '').toLowerCase();
  const buffer = await file.arrayBuffer();
  let rows;
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  } else {
    rows = new TextDecoder().decode(buffer)
      .split(/\r?\n/)
      .map(line => line.includes(';') ? line.split(';') : parseCsvLine(line));
  }
  return normalizeUsernameRows(rows || []);
}

export function parseUsernameText(text) {
  const rows = String(text || '')
    .split(/\r?\n|[;,]+/)
    .map(value => [value]);
  return normalizeUsernameRows(rows);
}

function normalizeUsernameRows(rows) {
  const nonEmptyRows = rows.filter(row => Array.isArray(row) && row.some(cell => String(cell || '').trim()));
  const firstRow = nonEmptyRows[0] || [];
  const headerIndex = firstRow.findIndex(cell => USERNAME_HEADERS.has(String(cell || '').trim().toLowerCase()));
  const hasHeader = headerIndex >= 0;
  const usernameIndex = hasHeader ? headerIndex : 0;
  const sourceRows = hasHeader ? nonEmptyRows.slice(1) : nonEmptyRows;
  const usernames = [];
  const seen = new Set();
  let invalidCount = 0;
  let duplicateCount = 0;

  for (const row of sourceRows) {
    const username = cleanUsername(row[usernameIndex]);
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) {
      invalidCount += 1;
      continue;
    }
    const key = username.toLowerCase();
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    usernames.push(username);
  }
  return { usernames, invalidCount, duplicateCount };
}

export function normalizeObjectRow(row) {
  const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [String(key).trim().toLowerCase(), value]));
  const username = cleanUsername(normalized.username || normalized.instagram_username || normalized.nick || normalized.nickname || normalized['ник']);
  const message = String(normalized.message || normalized.message_text || normalized.text || normalized['сообщение'] || '').trim();
  return username && message ? { username, message } : null;
}

export function dedupeRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const key = `${row.username.toLowerCase()}::${row.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
