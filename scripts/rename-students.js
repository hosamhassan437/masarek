'use strict';
/**
 * تحديث أسماء الطلاب من ملف (للاستخدام من السيرفر مباشرة).
 *
 *   node scripts/rename-students.js --file names.txt --class "ثانية ثانوي"            # معاينة بس
 *   node scripts/rename-students.js --file names.txt --class "ثانية ثانوي" --apply    # تنفيذ
 *
 * الملف: كل سطر "S2-01 الاسم" أو "S2-01,الاسم" أو اسم لوحده بالترتيب.
 */
const fs = require('fs');
const db = require('../src/db');
const { parseNameList } = require('../src/names');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

(async () => {
  const file = arg('file');
  const className = arg('class', 'ثانية ثانوي');
  const apply = process.argv.includes('--apply');
  if (!file) { console.error('محتاج --file names.txt'); process.exit(1); }

  await db.init();
  const klass = await db.one('SELECT * FROM classes WHERE name = $1', [className]);
  if (!klass) { console.error('الفصل مش موجود: ' + className); process.exit(1); }
  const rows = await db.all(
    `SELECT code, name FROM users WHERE role = 'student' AND class_id = $1 ORDER BY code`, [klass.id]);
  const parsed = parseNameList(fs.readFileSync(file, 'utf8'), rows.map((r) => r.code));
  const byCode = new Map(rows.map((r) => [r.code, r]));

  let changed = 0;
  let missing = 0;
  for (const u of parsed.updates) {
    const current = byCode.get(u.code);
    if (!current) { console.log('مش موجود:', u.code, u.name); missing += 1; continue; }
    if (current.name === u.name) continue;
    changed += 1;
    if (apply) {
      await db.query("UPDATE users SET name = $2 WHERE code = $1 AND role = 'student'", [u.code, u.name]);
    }
    console.log(`${apply ? 'اتحدّث' : 'هيتغيّر'}: ${u.code}  ${current.name} → ${u.name}`);
  }
  parsed.problems.forEach((p) => console.log('تنبيه:', p));
  console.log(`\n${apply ? 'اتحدّث' : 'هيتغيّر'} ${changed} اسم، ${missing} كود مش موجود، ${rows.length} حساب في ${className}.`);
  if (!apply) console.log('دي معاينة بس. ضيف --apply عشان تنفّذ.');
  await db.end();
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
