'use strict';
/**
 * استيراد صور شهادات الطلبة إلى المنصة.
 *
 * الاستخدام:
 *   node scripts/import-certificates.js <مجلد الصور> [--dry]
 *
 * بيطابق كل ملف مع طالب بطريقتين:
 *   1) كود الطالب في اسم الملف (زي S1-01.png أو S1-01-احمد.png)
 *   2) اسم الطالب بالعربي في اسم الملف (بعد توحيد الهمزات والمسافات)
 * وبيحفظ الصورة في جدول certificates. الملفات اللي مش بتتطابق بتتطبع في الآخر
 * مع الطلبة اللي لسه من غير شهادة.
 */
const fs = require('fs');
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
const db = require('../src/db');
const certificates = require('../src/certificates');
const names = require('../src/names');

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
};

/** توحيد الاسم العربي للمقارنة: همزات/تاء مربوطة/ياء + شيل المسافات والتشكيل. */
function normalizeName(raw) {
  return String(raw || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();
}

function codeFromFilename(base, codes) {
  const upper = base.toUpperCase();
  const hit = codes.find((code) => {
    const c = code.toUpperCase();
    return upper.startsWith(c) || upper.includes(' ' + c) || upper.includes('_' + c) || upper.includes('-' + c);
  });
  if (hit) return hit;
  const m = upper.match(/S\s?([12])\s?[-_ ]?(\d{1,2})/);
  return m ? `S${m[1]}-${String(Number(m[2])).padStart(2, '0')}` : null;
}

async function main() {
  const dir = process.argv[2];
  const dry = process.argv.includes('--dry');
  if (!dir) {
    console.error('لازم تحدد مجلد الصور: node scripts/import-certificates.js <dir>');
    process.exit(1);
  }
  if (!fs.existsSync(dir)) {
    console.error('المجلد مش موجود: ' + dir);
    process.exit(1);
  }

  const students = await db.all(
    "SELECT id, code, name, class_id FROM users WHERE role = 'student' ORDER BY code"
  );
  const codes = students.map((s) => s.code);
  const byCode = new Map(students.map((s) => [s.code.toUpperCase(), s]));
  const byName = new Map(students.map((s) => [normalizeName(s.name), s]));

  const files = fs
    .readdirSync(dir)
    .filter((f) => MIME[path.extname(f).toLowerCase()])
    .sort();

  const used = new Map(); // studentId -> file
  const unmatched = [];

  for (const f of files) {
    const base = path.basename(f, path.extname(f));
    let student = null;
    const code = codeFromFilename(base, codes);
    if (code && byCode.has(code.toUpperCase())) student = byCode.get(code.toUpperCase());
    if (!student) student = byName.get(normalizeName(base)) || null;
    if (!student) {
      // آخر محاولة: الاسم العربي جوه اسم الملف مع كلام زيادة
      const norm = normalizeName(base);
      for (const [key, s] of byName) {
        if (key.length > 6 && norm.includes(key)) { student = s; break; }
      }
    }
    if (!student) { unmatched.push(f); continue; }
    if (used.has(student.id)) { unmatched.push(f + ' (تكرار لكود ' + student.code + ')'); continue; }
    used.set(student.id, f);
  }

  const rows = [];
  for (const [studentId, file] of used) {
    const full = path.join(dir, file);
    const buffer = fs.readFileSync(full);
    const mime = MIME[path.extname(file).toLowerCase()];
    const student = students.find((s) => s.id === studentId);
    if (!dry) {
      await certificates.saveForStudent(studentId, {
        buffer,
        mime,
        filename: file,
        source: 'import',
        uploadedBy: 'scripts/import-certificates.js',
      });
    }
    rows.push({ code: student.code, name: student.name, file, kb: Math.round(buffer.length / 1024) });
  }

  rows.forEach((r) => console.log(`${dry ? '[dry] ' : ''}${r.code}  ${r.name}  <-  ${r.file} (${r.kb} ك.ب)`));
  const missing = students.filter((s) => !used.has(s.id));
  console.log('');
  console.log(`ملفات في المجلد: ${files.length}`);
  console.log(`اتطابقت: ${rows.length}${dry ? ' (تجربة بدون حفظ)' : ' (اتحفظت)'}`);
  console.log(`ملفات مش متطابقة: ${unmatched.length}${unmatched.length ? ' -> ' + unmatched.join(', ') : ''}`);
  console.log(`طلبة من غير شهادة: ${missing.length}${missing.length ? ' -> ' + missing.map((s) => s.code).join(', ') : ''}`);
  await db.end();
}

main().catch((err) => { console.error('FAIL', err.message); process.exit(1); });
