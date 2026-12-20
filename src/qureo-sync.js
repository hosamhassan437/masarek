'use strict';
const db = require('./db');
const secrets = require('./secrets');
const qureo = require('./qureo');

/**
 * تشغيل مزامنة QUREO: بيقرا الطلبة اللي عندهم بيانات دخول، بيسحب تقدّمهم واحد ورا التاني،
 * بيحدّث qureo_progress، وبيسجّل تقرير في qureo_sync_runs.
 */

async function candidates() {
  return db.all(
    `SELECT u.id, u.code, u.name, u.class_id, u.qureo_username, u.qureo_password_enc
       FROM users u
      WHERE u.role = 'student' AND u.active AND u.deleted_at IS NULL AND NOT u.qureo_sync_disabled
        AND u.qureo_username IS NOT NULL AND u.qureo_username <> ''
        AND u.qureo_password_enc IS NOT NULL
      ORDER BY u.code`,
    []
  );
}

async function saveCredentials(userId, qureoUsername, qureoPassword) {
  if (!secrets.hasKey()) throw new Error('QUREO_ENC_KEY مش متظبط، مينفعش نحفظ كلمة سر QUREO.');
  const enc = qureoPassword ? secrets.encrypt(qureoPassword) : null;
  await db.query('UPDATE users SET qureo_username = $2, qureo_password_enc = $3 WHERE id = $1', [
    userId,
    qureoUsername ? String(qureoUsername).trim() : null,
    enc,
  ]);
}

async function applyResult(studentId, data) {
  await db.query(
    `UPDATE qureo_progress SET chapters_done = $2, chapters_total = $3, status = $4,
            diamonds = $5, diamonds_total = $6, last_activity = $7, synced_at = now(),
            sync_error = NULL, section_id = $8, course_code = $9, updated_at = now()
      WHERE student_id = $1`,
    [
      studentId,
      data.chaptersDone,
      data.chaptersTotal,
      data.status,
      data.diamonds,
      data.diamondsTotal,
      data.lastActivity,
      data.sectionId,
      data.courseCode,
    ]
  );
}

async function recordError(studentId, message) {
  await db.query('UPDATE qureo_progress SET sync_error = $2, updated_at = now() WHERE student_id = $1', [
    studentId,
    String(message || '').slice(0, 300),
  ]);
}

async function runSync({ limit = 3, trigger = 'admin', delayMs = 1500 } = {}) {
  const started = Date.now();
  const run = await db.one(
    'INSERT INTO qureo_sync_runs (trigger_by, requested) VALUES ($1, $2) RETURNING id',
    [trigger, limit]
  );
  const all = await candidates();
  const byCode = new Map(all.map((s) => [s.code, s]));
  let okCount = 0;
  let failCount = 0;
  let stopped = '';

  const { results, stopped: stopReason } = await qureo.syncMany(all, {
    limit,
    delayMs,
    onResult: async (row) => {
      const student = byCode.get(row.code);
      if (!student) return;
      if (row.ok) {
        await applyResult(student.id, row.data);
        okCount += 1;
      } else {
        await recordError(student.id, `${row.kind}: ${row.error}`);
        failCount += 1;
      }
    },
  });
  stopped = stopReason || '';

  const report = results.map((r) => ({
    code: r.code,
    name: r.name,
    ok: r.ok,
    chapters: r.ok ? `${r.data.chaptersDone}/${r.data.chaptersTotal}` : null,
    diamonds: r.ok ? `${r.data.diamonds}/${r.data.diamondsTotal}` : null,
    lastActivity: r.ok && r.data.lastActivity ? new Date(r.data.lastActivity).toISOString() : null,
    error: r.ok ? null : `${r.kind}: ${r.error}`,
  }));

  await db.query(
    `UPDATE qureo_sync_runs SET finished_at = now(), ok_count = $2, fail_count = $3, skipped = $4,
            stopped = $5, report = $6::jsonb WHERE id = $1`,
    [run.id, okCount, failCount, Math.max(0, all.length - results.length), stopped, JSON.stringify(report)]
  );

  return {
    runId: run.id,
    total_with_credentials: all.length,
    attempted: results.length,
    ok: okCount,
    failed: failCount,
    remaining: Math.max(0, all.length - results.length),
    stopped,
    duration_ms: Date.now() - started,
    report,
  };
}

async function lastRun() {
  return db.one('SELECT * FROM qureo_sync_runs ORDER BY id DESC LIMIT 1', []);
}

module.exports = { candidates, saveCredentials, runSync, lastRun };
