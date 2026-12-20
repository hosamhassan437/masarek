'use strict';
const db = require('./db');

/**
 * إشعارات داخل المنصة.
 * - notifyClass: بتبعت إشعار لكل طلبة فصل (أو كل الطلبة لو classId فاضي).
 * - dedupe_key بيمنع تكرار نفس الإشعار لنفس الطالب (زي درس اتنشر مرتين).
 * - كل الدوال آمنة: لو حصل خطأ في الإشعار، العملية الأصلية (نشر درس/رفع كتاب) ما تفشلش.
 */

const KINDS = ['lesson', 'book', 'exam', 'event', 'session', 'announce'];

async function notifyClass(classId, opts) {
  const kind = KINDS.includes(opts.kind) ? opts.kind : 'announce';
  const title = String(opts.title || '').slice(0, 160);
  const body = String(opts.body || '').slice(0, 400);
  const link = String(opts.link || '').slice(0, 200);
  const dedupe = String(opts.dedupe || '').slice(0, 80);
  if (!title) return 0;
  try {
    const res = await db.query(
      `INSERT INTO public.notifications (student_id, kind, title, body, link, dedupe_key)
       SELECT u.id, $1, $2, $3, $4, $5
         FROM public.users u
        WHERE u.role = 'student' AND u.active AND u.deleted_at IS NULL
          AND ($6::int IS NULL OR u.class_id = $6)
       ON CONFLICT DO NOTHING`,
      [kind, title, body, link, dedupe, classId || null]
    );
    return (res.rows && res.rows.length) || res.rowCount || 0;
  } catch (err) {
    console.error('[notify] تعذّر إنشاء الإشعارات:', err.message);
    return 0;
  }
}

async function unreadCount(studentId) {
  try {
    const row = await db.one(
      'SELECT count(*)::int AS n FROM public.notifications WHERE student_id = $1 AND read_at IS NULL',
      [studentId]
    );
    return row ? row.n : 0;
  } catch (err) {
    return 0;
  }
}

async function listFor(studentId, limit) {
  return db.all(
    `SELECT id, kind, title, body, link, read_at, created_at
       FROM public.notifications
      WHERE student_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [studentId, Math.min(100, Number(limit) || 50)]
  );
}

module.exports = { notifyClass, unreadCount, listFor, KINDS };
