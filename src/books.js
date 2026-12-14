'use strict';
const crypto = require('crypto');
const db = require('./db');

/**
 * كتب الصفوف — الملف نفسه محفوظ في الداتابيز (bytea) لأن خطة Render المجانية
 * مالهاش قرص دائم، وأي ملف على الديسك بيضيع مع كل نشر.
 */

const MAX_BYTES = Number(process.env.BOOK_MAX_MB || 12) * 1024 * 1024;
const ALLOWED = new Set(['application/pdf']);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** كل كتب فصل معيّن (من غير الملف نفسه). */
async function listForClass(classId) {
  return db.all(
    `SELECT id, class_id, title, filename, mime_type, byte_size, sha256, sort, updated_at
       FROM books WHERE class_id = $1 ORDER BY sort, id`,
    [classId]
  );
}

/** كل الكتب لكل الفصول (لصفحة المعلم). */
async function listAll() {
  return db.all(
    `SELECT b.id, b.class_id, b.title, b.filename, b.mime_type, b.byte_size, b.updated_at, c.name AS class_name
       FROM books b JOIN classes c ON c.id = b.class_id ORDER BY c.sort NULLS LAST, b.sort, b.id`
  );
}

/** كتاب واحد لو فعلاً تبع فصل الطالب. */
async function fileForStudent(bookId, classId) {
  return db.one(
    `SELECT id, title, filename, mime_type, byte_size, data FROM books WHERE id = $1 AND class_id = $2`,
    [bookId, classId]
  );
}

/** رفع/استبدال كتاب: لو فيه كتاب بنفس العنوان في نفس الفصل بيستبدل ملفه. */
async function saveForClass({ classId, title, filename, buffer }) {
  if (!classId) throw new Error('الفصل مطلوب.');
  const cleanTitle = String(title || '').trim().slice(0, 200);
  if (!cleanTitle) throw new Error('اسم الكتاب مطلوب.');
  if (!buffer || !buffer.length) throw new Error('الملف فاضي.');
  if (buffer.length > MAX_BYTES) throw new Error('حجم الكتاب أكبر من الحد المسموح.');
  const head = buffer.subarray(0, 5).toString('latin1');
  if (head !== '%PDF-') throw new Error('الملف مش PDF سليم.');

  const meta = {
    classId,
    title: cleanTitle,
    filename: String(filename || 'book.pdf').slice(0, 160),
    mimeType: 'application/pdf',
    byteSize: buffer.length,
    sha256: sha256(buffer),
  };

  const existing = await db.one('SELECT id FROM books WHERE class_id = $1 AND title = $2', [classId, cleanTitle]);
  if (existing) {
    await db.query(
      `UPDATE books SET filename = $2, mime_type = $3, byte_size = $4, sha256 = $5, data = $6, updated_at = now() WHERE id = $1`,
      [existing.id, meta.filename, meta.mimeType, meta.byteSize, meta.sha256, buffer]
    );
    return { id: existing.id, replaced: true };
  }

  const row = await db.one(
    `INSERT INTO books (class_id, title, filename, mime_type, byte_size, sha256, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [classId, meta.title, meta.filename, meta.mimeType, meta.byteSize, meta.sha256, buffer]
  );
  return { id: row.id, replaced: false };
}

async function remove(bookId) {
  await db.query('DELETE FROM books WHERE id = $1', [bookId]);
}

module.exports = { listForClass, listAll, fileForStudent, saveForClass, remove, MAX_BYTES, ALLOWED };
