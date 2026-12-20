'use strict';
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');

/**
 * توليد كلمة سر مختلفة لكل طالب.
 *
 * متشغّلش لوحده: السكربت scripts/generate-passwords.js هو اللي بينده عليه،
 * وبيفضل في وضع المعاينة (dry run) إلا لو اتحط --apply.
 *
 * الحروف المستخدمة من غير المتشابهات (0/O و 1/l/I) عشان الطلبة مايتلخبطوش
 * وهما بيكتبوا من الكشف.
 */

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function randomPassword(len = 8) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

/** كل طالب في الفصل: كلمة سر جديدة (معاينة من غير كتابة، أو كتابة فعلية). */
async function assignForClass(classId, { apply = false, length = 8 } = {}) {
  const students = await db.all(
    `SELECT id, code, name FROM users
      WHERE role = 'student' AND active AND deleted_at IS NULL AND class_id = $1
      ORDER BY code`,
    [classId]
  );
  const rows = students.map((s) => ({ id: s.id, code: s.code, name: s.name, password: randomPassword(length) }));

  if (apply) {
    for (const row of rows) {
      // ملاحظة: مش بنلمس must_change_password — الكشف بيتطبع بالباسورد الجديد
      // ولو أجبرناه يغيّرها أول دخول الكشف يبقى قديم على طول.
      await db.query(
        `UPDATE users SET password_hash = $2, initial_password = $3 WHERE id = $1`,
        [row.id, auth.hashPassword(row.password), row.password]
      );
    }
  }
  return rows;
}

module.exports = { randomPassword, assignForClass };
