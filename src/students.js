'use strict';
const db = require('./db');
const auth = require('./auth');
const D = require('./data');

/**
 * إضافة طالب من اللوحة.
 *
 * - الكود بيتولّد بالترتيب من أكواد الفصل نفسها (S1-33 → S1-34)، وينفع المستر
 *   يعدّله قبل الحفظ.
 * - كلمة السر هي الموحدة بتاعة الفصل (نفس اللي باقي الطلبة بيدخلوا بيها)،
 *   فالطالب بيدخل على طول من غير ما يغيّرها.
 */

const CODE_RE = /^[A-Z]{1,3}\d{0,2}-\d{1,4}$/;

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/** بادئة الأكواد المستخدمة فعلًا في الفصل (S1 / S2 …) وأعلى رقم وصلوا له. */
async function codePattern(classId) {
  const rows = await db.all(
    `SELECT code FROM users WHERE role = 'student' AND deleted_at IS NULL AND class_id = $1
       AND code ~ '^[A-Za-z]{1,3}[0-9]{0,2}-[0-9]{1,4}$'`,
    [classId]
  );
  const counts = new Map();
  let max = 0;
  let prefix = '';
  rows.forEach((r) => {
    const m = String(r.code).toUpperCase().match(/^([A-Z]{1,3}[0-9]{0,2})-([0-9]{1,4})$/);
    if (!m) return;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    if (!prefix || (counts.get(m[1]) || 0) >= (counts.get(prefix) || 0)) prefix = m[1];
    if (m[1] === prefix) max = Math.max(max, Number(m[2]));
  });
  if (!prefix) {
    const klass = await db.one('SELECT sort, name FROM classes WHERE id = $1', [classId]);
    prefix = 'S' + (klass && klass.sort ? klass.sort : 1);
  } else {
    // أعلى رقم في البادئة اللي وقعنا عليها (مش في كل الأكواد)
    max = rows.reduce((acc, r) => {
      const m = String(r.code).toUpperCase().match(/^([A-Z]{1,3}[0-9]{0,2})-([0-9]{1,4})$/);
      return m && m[1] === prefix ? Math.max(acc, Number(m[2])) : acc;
    }, 0);
  }
  return { prefix, max };
}

async function nextCode(classId) {
  const { prefix, max } = await codePattern(classId);
  return prefix + '-' + pad2(max + 1);
}

/** الكلمة الموحدة للفصل: أشهر كلمة سر أولية بين طلبة الفصل (مش بنطبعها في أي لوج). */
async function unifiedPassword(classId) {
  const same = await db.one(
    `SELECT initial_password AS pw FROM users
      WHERE role = 'student' AND class_id = $1 AND coalesce(initial_password, '') <> ''
      GROUP BY initial_password ORDER BY count(*) DESC LIMIT 1`,
    [classId]
  );
  if (same && same.pw) return String(same.pw);
  const any = await db.one(
    `SELECT initial_password AS pw FROM users
      WHERE role = 'student' AND coalesce(initial_password, '') <> ''
      GROUP BY initial_password ORDER BY count(*) DESC LIMIT 1`
  );
  if (any && any.pw) return String(any.pw);
  return auth.randomPassword(8);
}

async function addStudent({ classId, name, code }) {
  const cleanName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (cleanName.split(' ').filter(Boolean).length < 2) {
    throw new Error('اكتب اسم الطالب (الاسم واسم الأب على الأقل).');
  }
  const klass = await db.one('SELECT id, name FROM classes WHERE id = $1', [classId]);
  if (!klass) throw new Error('اختار الفصل الأول.');

  let finalCode = String(code || '').replace(/\s+/g, '').toUpperCase();
  if (!finalCode) finalCode = await nextCode(classId);
  if (!CODE_RE.test(finalCode)) {
    throw new Error('الكود بالشكل ده: S2-63 — حروف إنجليزي وشرطة وأرقام.');
  }
  const taken = await db.one('SELECT id FROM users WHERE upper(code) = $1 AND deleted_at IS NULL', [finalCode]);
  if (taken) throw new Error('الكود ' + finalCode + ' مستخدم قبل كده — غيّره أو سيبه فاضي وأنا أولّد واحد.');

  const password = await unifiedPassword(classId);
  const row = await db.one(
    `INSERT INTO users (code, name, role, class_id, password_hash, initial_password, must_change_password, active)
     VALUES ($1,$2,'student',$3,$4,$5,FALSE,TRUE) RETURNING id, code, name, class_id`,
    [finalCode, cleanName, classId, auth.hashPassword(password), password]
  );
  await db.query(
    `INSERT INTO qureo_progress (student_id, track, chapters_total, status) VALUES ($1,$2,42,'لم يبدأ')
     ON CONFLICT (student_id) DO NOTHING`,
    [row.id, D.QUREO.track]
  );
  return { id: row.id, code: row.code, name: row.name, classId: row.class_id, password, className: klass.name };
}

async function classCounts() {
  const rows = await db.all("SELECT class_id, count(*)::int AS n FROM users WHERE role = 'student' AND deleted_at IS NULL GROUP BY class_id");
  const map = {};
  rows.forEach((r) => { map[r.class_id] = r.n; });
  return map;
}

module.exports = { nextCode, unifiedPassword, addStudent, classCounts, CODE_RE };
