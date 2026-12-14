'use strict';
const db = require('./db');

/**
 * مواد كل فصل — إعداد في قاعدة البيانات (class_subjects) مش hardcoded في الصفحات.
 *
 * الافتراضي عند أول تشغيل:
 *   أولى ثانوي  → البرمجة (QUREO) مفعّلة، الثقافة المالية (SPRIX) مقفولة.
 *   ثانية ثانوي → البرمجة (QUREO) + الثقافة المالية (SPRIX) مفعّلتين.
 * المعلم يقدر يغيّر ده من صفحة «المنهج» في لوحة المعلم.
 */

const DEFAULTS = [
  {
    subject_key: 'qureo',
    name: 'البرمجة والذكاء الاصطناعي',
    platform: 'منصة QUREO',
    unit_label: 'فصل',
    units_total: 42,
    sort: 1,
    enabledIn: ['أولى ثانوي', 'ثانية ثانوي'],
  },
  {
    subject_key: 'sprix',
    name: 'الثقافة المالية',
    platform: 'منصة SPRIX',
    unit_label: 'جزء',
    units_total: 135,
    sort: 2,
    enabledIn: ['ثانية ثانوي'],
  },
];

/** مفتاح المادة من اسم المادة في جدول courses (لو المادة مش منصة، بيرجع null). */
const COURSE_KEYS = [
  { match: 'برمج', key: 'qureo' },
  { match: 'مالي', key: 'sprix' },
];

function courseSubjectKey(subject) {
  const s = String(subject || '');
  const hit = COURSE_KEYS.find((c) => s.includes(c.match));
  return hit ? hit.key : null;
}

/** بيتأكد إن كل فصل عنده صفوف المواد الافتراضية (بيشتغل على قاعدة موجودة كمان). */
async function ensureDefaults() {
  const classes = await db.all('SELECT id, name FROM classes ORDER BY sort, id', []);
  for (const c of classes) {
    for (const d of DEFAULTS) {
      await db.query(
        `INSERT INTO class_subjects (class_id, subject_key, name, platform, unit_label, units_total, enabled, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (class_id, subject_key) DO NOTHING`,
        [c.id, d.subject_key, d.name, d.platform, d.unit_label, d.units_total, d.enabledIn.includes(c.name), d.sort]
      );
    }
  }
}

async function listForClass(classId) {
  return db.all('SELECT * FROM class_subjects WHERE class_id = $1 ORDER BY sort, id', [classId]);
}

async function enabledForClass(classId) {
  const rows = await listForClass(classId);
  return rows.filter((r) => r.enabled);
}

/** بيفلتر مواد المنهج: أي مادة ليها مفتاح ومقفولة للفصل بتتشال. */
function filterCourses(courses, enabledSubjects) {
  const keys = new Set(enabledSubjects.map((s) => s.subject_key));
  return courses.filter((c) => {
    const key = courseSubjectKey(c.subject);
    return !key || keys.has(key);
  });
}

function isEnabled(enabledSubjects, key) {
  return enabledSubjects.some((s) => s.subject_key === key);
}

/**
 * كارت تقدّم لكل مادة مفعّلة للفصل.
 * QUREO بيتقرا من qureo_progress، وأي مادة تانية من subject_progress.
 */
async function progressCards(studentId, classId) {
  const subjects = await enabledForClass(classId);
  if (!subjects.length) return [];
  const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [studentId]);
  const rows = await db.all('SELECT * FROM subject_progress WHERE student_id = $1', [studentId]);
  const byKey = new Map(rows.map((r) => [r.subject_key, r]));

  return subjects.map((s) => {
    const base = {
      key: s.subject_key,
      name: s.name,
      platform: s.platform,
      unitLabel: s.unit_label,
      done: 0,
      total: s.units_total,
      status: 'لم يبدأ',
      note: '',
      certificate_on: null,
    };
    if (s.subject_key === 'qureo') {
      if (qureo) {
        base.done = qureo.chapters_done;
        base.total = qureo.chapters_total;
        base.status = qureo.status;
        base.note = String(qureo.track || '').replace(/^QUREO\s*[—-]\s*/, '');
        base.certificate_on = qureo.certificate_on;
      }
      return base;
    }
    const p = byKey.get(s.subject_key);
    if (p) {
      base.done = p.done;
      base.total = p.total || s.units_total;
      base.status = p.status;
      base.note = p.note;
    }
    return base;
  });
}

/** تقدّم مادة غير QUREO (بيتحفظ من صفحة الطالب في لوحة المعلم). */
async function saveProgress(studentId, subjectKey, { done, total, status, note }) {
  await db.query(
    `INSERT INTO subject_progress (student_id, subject_key, done, total, status, note, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6, now())
     ON CONFLICT (student_id, subject_key)
     DO UPDATE SET done = EXCLUDED.done, total = EXCLUDED.total, status = EXCLUDED.status,
                   note = EXCLUDED.note, updated_at = now()`,
    [studentId, subjectKey, Number(done) || 0, Number(total) || 0, String(status || 'لم يبدأ'), String(note || '')]
  );
}

async function setEnabled(classId, subjectKey, enabled) {
  await db.query('UPDATE class_subjects SET enabled = $3 WHERE class_id = $1 AND subject_key = $2', [
    classId,
    subjectKey,
    !!enabled,
  ]);
}

module.exports = {
  DEFAULTS,
  courseSubjectKey,
  ensureDefaults,
  listForClass,
  enabledForClass,
  filterCourses,
  isEnabled,
  progressCards,
  saveProgress,
  setEnabled,
};
