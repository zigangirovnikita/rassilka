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
