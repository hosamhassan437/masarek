'use strict';
/**
 * كلمات سر مختلفة لكل طالب + طباعة الكشف.
 *
 * الافتراضي: معاينة بس (مفيش أي تغيير في القاعدة).
 * للتطبيق الفعلي:  node scripts/generate-passwords.js --class 2 --apply
 *
 * بعد التطبيق، كشف الحسابات في لوحة المعلم (/admin/accounts و PDF) بيطبع
 * كلمة سر كل طالب لوحده تلقائيًا، لأن الكشف بيقرا initial_password لكل صف.
 */
const db = require('../src/db');
const passwords = require('../src/passwords');

function arg(name, fallback = null) {
  const i = process.argv.indexOf('--' + name);
  return i > -1 ? process.argv[i + 1] : fallback;
}

(async () => {
  const apply = process.argv.includes('--apply');
  const classId = Number(arg('class', 0));
  if (!classId) {
    console.error('لازم تحدد الفصل: --class 1 أو --class 2');
    process.exit(1);
  }
  const cls = await db.one('SELECT id, name FROM classes WHERE id = $1', [classId]);
  if (!cls) {
    console.error('الفصل مش موجود.');
    process.exit(1);
  }

  const length = Number(arg('length', 10)) || 10;
  const rows = await passwords.assignForClass(classId, { apply, length });

  console.log(`${apply ? 'تطبيق فعلي' : 'معاينة فقط — مفيش تغيير'} · ${cls.name} · ${rows.length} طالب`);
  console.log('code\tname\tpassword');
  for (const r of rows) console.log(`${r.code}\t${r.name}\t${r.password}`);
  if (!apply) console.log('\n(مفيش حاجة اتغيرت. لو عايز تطبّق: زوّد --apply)');
  await db.end();
})().catch(async (err) => {
  console.error('فشل:', err.message);
  try { await db.end(); } catch (e) { /* ignore */ }
  process.exit(1);
});
