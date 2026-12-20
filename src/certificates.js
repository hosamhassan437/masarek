'use strict';
const crypto = require('crypto');
const db = require('./db');

/**
 * شهادات الطلبة كصور محفوظة في الداتابيز (ملف واحد لكل طالب).
 *
 * ليه في الداتابيز مش على الديسك: خطة Render المجانية مالهاش قرص دائم، أي ملف
 * على الديسك بيضيع مع كل نشر. التخزين هنا بيخلي الملف يفضل موجود ويطلع من
 * دومين المنصة نفسه من غير أي اعتماد على QUREO أو أي خدمة خارجية.
 */

const MAX_BYTES = 8 * 1024 * 1024; // 8 ميجا سقف معقول لصورة شهادة
const ALLOWED = new Set(['image/png', 'image/jpeg', 'application/pdf']);

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** بيانات الشهادة من غير الصورة نفسها. */
async function metaForStudent(studentId) {
  return db.one(
    `SELECT student_id, filename, mime_type, byte_size, sha256, source, updated_at
       FROM certificates WHERE student_id = $1`,
    [studentId]
  );
}

/** الشهادة كاملة (بالصورة) — بتستخدم وقت التحميل/العرض بس. */
async function fileForStudent(studentId) {
  return db.one(
    'SELECT student_id, filename, mime_type, byte_size, image_data FROM certificates WHERE student_id = $1',
    [studentId]
  );
}

/** حفظ/استبدال شهادة طالب. */
async function saveForStudent(studentId, opts) {
  const o = opts || {};
  const buffer = Buffer.isBuffer(o.buffer) ? o.buffer : Buffer.from(o.buffer || []);
  if (!buffer.length) throw new Error('ملف الشهادة فاضي.');
  if (buffer.length > MAX_BYTES) throw new Error('ملف الشهادة أكبر من 8 ميجا.');
  const mime = String(o.mime || 'image/png');
  if (!ALLOWED.has(mime)) throw new Error('نوع الملف مش مدعوم: ' + mime);
  const filename = String(o.filename || 'certificate-' + studentId).slice(0, 200);
  const source = String(o.source || 'import').slice(0, 40);
  const by = String(o.uploadedBy || '').slice(0, 120);
  const row = await db.one(
    `INSERT INTO certificates (student_id, filename, mime_type, byte_size, sha256, source, uploaded_by, image_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (student_id) DO UPDATE SET
       filename = EXCLUDED.filename, mime_type = EXCLUDED.mime_type, byte_size = EXCLUDED.byte_size,
       sha256 = EXCLUDED.sha256, source = EXCLUDED.source, uploaded_by = EXCLUDED.uploaded_by,
       image_data = EXCLUDED.image_data, updated_at = now()
     RETURNING student_id, filename, mime_type, byte_size, sha256, source, updated_at`,
    [studentId, filename, mime, buffer.length, sha256(buffer), source, by, buffer]
  );
  return row;
}

async function removeForStudent(studentId) {
  return db.query('DELETE FROM certificates WHERE student_id = $1', [studentId]);
}

/** إحصائيات سريعة للوحة المعلم: مين عنده صورة ومين لأ. */
async function coverage() {
  return db.one(
    `SELECT count(*)::int total_students,
            count(c.student_id)::int with_certificate,
            count(*) FILTER (WHERE c.student_id IS NULL)::int without_certificate
       FROM users u LEFT JOIN certificates c ON c.student_id = u.id
      WHERE u.role = 'student' AND u.deleted_at IS NULL`
  );
}

module.exports = { metaForStudent, fileForStudent, saveForStudent, removeForStudent, coverage, MAX_BYTES, ALLOWED };
