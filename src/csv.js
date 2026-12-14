'use strict';

/** CSV بسيط (فاصلة) مع دعم علامات التنصيص و BOM. */
function parseCsv(text) {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  const clean = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}

const CODE_RE = /^S\d-\d{1,2}$/i;

/**
 * ملفات حسابات QUREO: كود مسارك, كود الطالب, [الاسم], كلمة مرور QUREO
 * بيرجّع [{code, username, password}] — ومن غير طباعة أي سر.
 */
function parseCredentialsCsv(text) {
  const out = [];
  for (const r of parseCsv(text)) {
    const cells = r.map((c) => String(c || '').trim());
    const codeCell = cells.find((c) => CODE_RE.test(c));
    if (!codeCell) continue;
    const digits = cells.filter((c) => /^\d{6,12}$/.test(c));
    const password = cells[cells.length - 1];
    if (!digits.length || !password) continue;
    out.push({ code: codeCell.toUpperCase(), username: digits[digits.length - 1], password });
  }
  return out;
}

module.exports = { parseCsv, parseCredentialsCsv };
