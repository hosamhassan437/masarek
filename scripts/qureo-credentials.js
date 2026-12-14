'use strict';
/**
 * استيراد بيانات دخول QUREO لكل طالب وتخزينها مشفّرة.
 *
 * الاستخدام:
 *   QUREO_ENC_KEY=... node scripts/qureo-credentials.js --file creds.csv            (معاينة)
 *   QUREO_ENC_KEY=... node scripts/qureo-credentials.js --file creds.csv --apply    (تنفيذ)
 *   ... --codes S1-01,S2-01        لو عايز طلبة بعينهم بس
 *   ... --from-json creds.json     لو البيانات في JSON [{code, qureo_id, password}]
 *
 * شكل الـCSV المتوقع (زي ملفات QUREO): كود مسارك, كود الطالب, [الاسم], كلمة مرور QUREO
 * أول عمود كود المنصة (S1-01)، وعمود فيه 9 أرقام هو كود QUREO، وآخر عمود فيه الباسورد.
 * الباسورد بيتخزن مشفّر بمفتاح QUREO_ENC_KEY، ومش بيتم طبعه في أي مخرجات.
 */
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const secrets = require('../src/secrets');
const sync = require('../src/qureo-sync');

function parseCsv(text) {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');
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

function looksLikeCode(v) {
  return /^S\d-\d{1,2}$/i.test(String(v || '').trim());
}

function fromCsv(text) {
  const rows = parseCsv(text);
  const out = [];
  for (const r of rows) {
    const cells = r.map((c) => String(c || '').trim());
    const codeCell = cells.find(looksLikeCode);
    if (!codeCell) continue;
    const digits = cells.filter((c) => /^\d{6,12}$/.test(c));
    const password = cells[cells.length - 1];
    if (!digits.length || !password) continue;
    out.push({ code: codeCell.toUpperCase(), qureo_id: digits[digits.length - 1], password });
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf('--' + name);
    return i === -1 ? null : args[i + 1];
  };
  const apply = args.includes('--apply');
  const codes = (flag('codes') || '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
  const file = flag('file');
  const json = flag('from-json');

  if (!secrets.hasKey()) {
    console.error('لازم QUREO_ENC_KEY قبل ما نحفظ أي كلمة سر.');
    process.exit(1);
  }
  let items = [];
  if (json) items = JSON.parse(fs.readFileSync(json, 'utf8'));
  else if (file) items = fromCsv(fs.readFileSync(file, 'utf8'));
  else { console.error('حدد --file أو --from-json'); process.exit(1); }

  if (codes.length) items = items.filter((it) => codes.includes(String(it.code).toUpperCase()));
  console.log(`اتقرأ ${items.length} صف`);

  const users = await db.all("SELECT id, code FROM users WHERE role = 'student'", []);
  const byCode = new Map(users.map((u) => [u.code, u.id]));
  let ok = 0;
  let missing = 0;
  for (const it of items) {
    const id = byCode.get(String(it.code).toUpperCase());
    if (!id) { missing += 1; continue; }
    if (!apply) { ok += 1; continue; }
    await sync.saveCredentials(id, it.qureo_id, it.password);
    ok += 1;
  }
  console.log(`${apply ? 'اتحفظ' : 'هيتحفظ'} ${ok} · كود مش موجود في المنصة ${missing}`);
  if (!apply) console.log('دي معاينة. ضيف --apply عشان تنفّذ.');
}

main().catch((err) => { console.error('فشل:', err.message); process.exit(1); });
