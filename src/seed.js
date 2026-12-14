'use strict';
const db = require('./db');
const auth = require('./auth');
const D = require('./data');

/**
 * تعبئة أولى: بتشتغل مرة واحدة بس (لو جدول الفصول فاضي)، وكله في معاملة واحدة
 * عشان ما يسبش قاعدة نص مليانة لو حصل خطأ في النص.
 * بترجّع ملخص، وكلمة سر الأدمن لو اتولدت.
 */
async function seedIfEmpty(log = console.log) {
  const existing = await db.one('SELECT count(*)::int AS n FROM classes');
  if (existing && existing.n > 0) return { seeded: false };

  const adminCode = (process.env.ADMIN_CODE || 'HOSAM').trim().toUpperCase();
  const adminName = process.env.ADMIN_NAME || 'Mr. Hosam Hassan Abdelhafeez';
  const adminPassword = process.env.ADMIN_PASSWORD || auth.randomPassword(10);
  const mustChange = !process.env.ADMIN_PASSWORD;

  const tx = await db.begin();
  try {
    const classIds = {};
    for (const c of D.CLASSES) {
      const row = (await tx.query('INSERT INTO classes (name, grade, sort) VALUES ($1,$2,$3) RETURNING id', [c.name, c.grade, c.sort])).rows[0];
      classIds[c.name] = row.id;
    }

    for (const course of D.COURSES) {
      await tx.query(
        'INSERT INTO courses (class_id, subject, source, size, status, sort) VALUES ($1,$2,$3,$4,$5,$6)',
        [classIds[course.klass], course.subject, course.source, course.size, course.status, course.sort]
      );
    }

    for (const ev of D.EVENTS) {
      await tx.query(
        'INSERT INTO events (title, kind, event_date, class_id, done, sort) VALUES ($1,$2,$3,$4,$5,$6)',
        [ev.title, ev.kind, ev.date, classIds[ev.class] || null, ev.done, ev.sort]
      );
    }

    for (const ex of D.EXAMS) {
      await tx.query(
        'INSERT INTO exams (class_id, title, subject, details, exam_date, status, max_score) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [classIds[ex.klass], ex.title, ex.subject, ex.details, ex.date, ex.status, ex.max]
      );
    }

    let sort = 1;
    for (const t of D.TIMETABLE) {
      await tx.query(
        'INSERT INTO timetable (weekday, period, subject, class_label, sort) VALUES ($1,$2,$3,$4,$5)',
        [t.weekday, t.period, t.subject, t.class_label, sort]
      );
      sort += 1;
    }

    /* ---------- الحسابات ---------- */
    const admin = (await tx.query(
      `INSERT INTO users (code, name, role, password_hash, initial_password, must_change_password)
       VALUES ($1,$2,'teacher',$3,$4,$5) RETURNING id`,
      [adminCode, adminName, auth.hashPassword(adminPassword), mustChange ? adminPassword : null, mustChange]
    )).rows[0];

    const students = [];
    D.FIRST_SECONDARY_NAMES.forEach((name, i) => {
      students.push({ code: `S1-${String(i + 1).padStart(2, '0')}`, name, classId: classIds['أولى ثانوي'] });
    });
    for (let i = 1; i <= D.SECOND_SECONDARY_COUNT; i += 1) {
      students.push({ code: `S2-${String(i).padStart(2, '0')}`, name: `طالب ثانية ثانوي ${i}`, classId: classIds['ثانية ثانوي'] });
    }

    const credentials = [];
    for (const s of students) {
      const password = auth.randomPassword(8);
      const row = (await tx.query(
        `INSERT INTO users (code, name, role, class_id, password_hash, initial_password, must_change_password)
         VALUES ($1,$2,'student',$3,$4,$5,TRUE) RETURNING id`,
        [s.code, s.name, s.classId, auth.hashPassword(password), password]
      )).rows[0];
      await tx.query(
        `INSERT INTO qureo_progress (student_id, track, chapters_done, chapters_total, certificate_on, status)
         VALUES ($1,$2,$3,$4,$5,'مكتمل')`,
        [row.id, D.QUREO.track, D.QUREO.total, D.QUREO.total, D.QUREO.certificateOn]
      );
      credentials.push({ code: s.code, name: s.name, password });
    }

    await tx.commit();

    log(`[seed] اتعملت: ${D.CLASSES.length} فصول، ${students.length} طالب، ${D.EXAMS.length} امتحان، ${D.EVENTS.length} موعد.`);
    if (mustChange) {
      log(`[seed] حساب المعلم: ${adminCode} — كلمة السر المؤقتة: ${adminPassword} (بيتطلب تغييرها أول دخول)`);
    } else {
      log(`[seed] حساب المعلم: ${adminCode} — بكلمة السر اللي في ADMIN_PASSWORD.`);
    }
    return { seeded: true, adminCode, adminPassword, adminId: admin.id, credentials };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

module.exports = { seedIfEmpty };
