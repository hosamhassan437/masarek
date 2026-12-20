'use strict';
const crypto = require('crypto');
const db = require('./db');

/**
 * المشروعات والمجموعات.
 *
 * - كل صف ليه مجموعات (الافتراضي 5 طلاب في المجموعة)، ولكل مجموعة اسم مشروع
 *   وسؤال رئيسي وأسئلة فرعية، ولكل طالب «المطلوب منه» نص حر.
 * - ملفات المشروع بتتخزن في القاعدة (bytea) لأن خطة Render المجانية مالهاش قرص
 *   دائم. الرفع بييجي base64 في JSON زي الكتب، والحد الأقصى صغير عشان السيرفر.
 */

const MAX_BYTES = Number(process.env.PROJECT_MAX_MB || 8) * 1024 * 1024;
const KINDS = {
  pdf: { mime: 'application/pdf', label: 'PDF' },
  ppt: { mime: 'application/vnd.ms-powerpoint', label: 'PowerPoint' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' },
  html: { mime: 'text/html; charset=utf-8', label: 'صفحة HTML' },
  zip: { mime: 'application/zip', label: 'ملف مضغوط' },
  jpg: { mime: 'image/jpeg', label: 'صورة JPG' },
  png: { mime: 'image/png', label: 'صورة PNG' },
  webp: { mime: 'image/webp', label: 'صورة WEBP' },
};
const IMAGE_KINDS = new Set(['jpg', 'png', 'webp']);

/** بصمة الملف (SHA-256) — بتتحسب وقت الرفع وبتتراجع وقت التنزيل. */
function hashOf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

let ready = null;
function ensure() {
  if (ready) return ready;
  ready = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.project_groups (
        id            SERIAL PRIMARY KEY,
        class_id      INTEGER REFERENCES public.classes(id) ON DELETE CASCADE,
        name          TEXT NOT NULL DEFAULT '',
        project_title TEXT NOT NULL DEFAULT '',
        main_question TEXT NOT NULL DEFAULT '',
        sub_questions TEXT NOT NULL DEFAULT '',
        sort          INTEGER NOT NULL DEFAULT 0,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await db.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES public.project_groups(id) ON DELETE SET NULL');
    await db.query("ALTER TABLE public.users ADD COLUMN IF NOT EXISTS group_task TEXT NOT NULL DEFAULT ''");
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.project_files (
        id         SERIAL PRIMARY KEY,
        class_id   INTEGER REFERENCES public.classes(id) ON DELETE CASCADE,
        group_id   INTEGER REFERENCES public.project_groups(id) ON DELETE CASCADE,
        title      TEXT NOT NULL DEFAULT '',
        file_name  TEXT NOT NULL,
        mime_type  TEXT NOT NULL DEFAULT '',
        kind       TEXT NOT NULL DEFAULT 'other',
        byte_size  INTEGER NOT NULL DEFAULT 0,
        sha256     TEXT NOT NULL DEFAULT '',
        data       BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await db.query("ALTER TABLE public.project_files ADD COLUMN IF NOT EXISTS sha256 TEXT NOT NULL DEFAULT ''");
    await db.query('CREATE INDEX IF NOT EXISTS project_files_group_idx ON public.project_files (group_id)');
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

function kindOf(filename) {
  const m = String(filename || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = m ? m[1] : '';
  if (ext === 'htm') return 'html';
  if (ext === 'jpeg' || ext === 'jpe') return 'jpg';
  return KINDS[ext] ? ext : '';
}

async function listGroups(classId) {
  await ensure();
  const groups = await db.all(
    `SELECT g.*, (SELECT count(*)::int FROM users u WHERE u.group_id = g.id) AS members
       FROM public.project_groups g WHERE g.class_id = $1 ORDER BY g.sort, g.id`, [classId]
  );
  const members = await db.all(
    `SELECT u.id, u.code, u.name, u.group_id, u.group_task
       FROM users u WHERE u.role = 'student' AND u.class_id = $1 ORDER BY u.name`, [classId]
  );
  const files = await db.all(
    `SELECT id, group_id, title, file_name, mime_type, kind, byte_size, sha256, created_at
       FROM public.project_files WHERE class_id = $1 ORDER BY id DESC`, [classId]
  );
  groups.forEach((g) => {
    g.members = members.filter((m) => m.group_id === g.id);
    g.files = files.filter((f) => f.group_id === g.id);
  });
  return { groups, members, files };
}

/** مجموعة جديدة باسم يكتبه المعلم (مفيش أي أسماء أوتوماتيك). */
async function createGroup(classId, name) {
  await ensure();
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new Error('اكتب اسم المجموعة الأول.');
  const last = await db.one('SELECT COALESCE(MAX(sort), 0) AS s FROM public.project_groups WHERE class_id = $1', [classId]);
  const r = await db.one(
    `INSERT INTO public.project_groups (class_id, name, sort) VALUES ($1, $2, $3) RETURNING id`,
    [classId, clean, Number(last.s) + 10]
  );
  return { id: r.id, name: clean };
}

async function deleteGroup(id) {
  await ensure();
  await db.query('UPDATE users SET group_id = NULL WHERE group_id = $1', [id]);
  await db.query('DELETE FROM public.project_groups WHERE id = $1', [id]);
}

/** حفظ بيانات المجموعات + مهام الطلبة + نقل طالب لمجموعة تانية. */
async function saveGroups(classId, body) {
  await ensure();
  const groups = await db.all('SELECT id FROM public.project_groups WHERE class_id = $1', [classId]);
  const allowed = new Set(groups.map((g) => g.id));
  let changed = 0;
  for (const g of groups) {
    const key = 'g_' + g.id + '_';
    if (body[key + 'name'] === undefined) continue;
    const name = String(body[key + 'name'] || '').trim().slice(0, 80);
    const projectTitle = String(body[key + 'project_title'] || '').trim().slice(0, 160);
    const mainQ = String(body[key + 'main_question'] || '').trim().slice(0, 400);
    const subQ = String(body[key + 'sub_questions'] || '').trim().slice(0, 2000);
    await db.query(
      `UPDATE public.project_groups SET name = $2, project_title = $3, main_question = $4,
              sub_questions = $5, updated_at = now() WHERE id = $1`,
      [g.id, name, projectTitle, mainQ, subQ]
    );
    changed++;
  }
  const members = await db.all('SELECT id FROM users WHERE role = \'student\' AND class_id = $1', [classId]);
  for (const m of members) {
    const taskKey = 'm_' + m.id + '_task';
    const groupKey = 'm_' + m.id + '_group';
    const task = body[taskKey];
    const group = body[groupKey];
    if (task === undefined && group === undefined) continue;
    if (task !== undefined) {
      await db.query('UPDATE users SET group_task = $2 WHERE id = $1', [m.id, String(task).trim().slice(0, 300)]);
    }
    if (group !== undefined) {
      const gid = String(group) === '' || String(group) === '0' ? null : Number(group);
      if (gid === null || allowed.has(gid)) {
        await db.query('UPDATE users SET group_id = $2 WHERE id = $1', [m.id, gid]);
      }
    }
  }
  return { groups: changed, members: members.length };
}

async function addFile({ classId, groupId, title, filename, mime, data }) {
  await ensure();
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data || ''), 'base64');
  if (!buf.length) throw new Error('الملف فاضي.');
  if (buf.length > MAX_BYTES) throw new Error(`الملف أكبر من الحد (${Math.round(MAX_BYTES / 1048576)} ميجا).`);
  const kind = kindOf(filename);
  if (!kind) throw new Error('نوع الملف مش مدعوم. المسموح: PDF، PowerPoint، HTML، ZIP، صور JPG/PNG/WEBP.');
  const sha = hashOf(buf);
  const r = await db.one(
    `INSERT INTO public.project_files (class_id, group_id, title, file_name, mime_type, kind, byte_size, sha256, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [classId, groupId || null, String(title || '').trim().slice(0, 160), String(filename).slice(0, 160),
      String(mime || '').slice(0, 120) || KINDS[kind].mime, kind, buf.length, sha, buf]
  );
  return { id: r.id, kind, bytes: buf.length, sha256: sha };
}

async function getFile(id) {
  await ensure();
  return db.one(
    `SELECT f.*, c.name AS class_name FROM public.project_files f
       LEFT JOIN classes c ON c.id = f.class_id WHERE f.id = $1`, [id]
  );
}

async function removeFile(id) {
  await ensure();
  await db.query('DELETE FROM public.project_files WHERE id = $1', [id]);
}

/** كل حاجة الطالب محتاجها: مجموعته + ملفاتها. */
async function forStudent(user) {
  await ensure();
  const group = user.group_id
    ? await db.one('SELECT * FROM public.project_groups WHERE id = $1', [user.group_id])
    : null;
  const files = group
    ? await db.all(
      `SELECT id, group_id, title, file_name, mime_type, kind, byte_size, sha256, created_at
         FROM public.project_files WHERE group_id = $1 ORDER BY id DESC`, [group.id]
    )
    : [];
  return { group, files, task: String(user.group_task || '') };
}

/** بيراجع إن اللي متخزن سليم: الحجم مطابق والبصمة مطابقة. */
function checkIntegrity(file) {
  const buf = Buffer.isBuffer(file && file.data) ? file.data : Buffer.alloc(0);
  const hash = hashOf(buf);
  const stored = String((file && file.sha256) || '');
  const sizeOk = Number(file && file.byte_size) === buf.length;
  const hashOk = !stored || stored === hash;
  return { ok: sizeOk && hashOk, sizeOk, hashOk, hash, bytes: buf.length };
}

module.exports = {
  MAX_BYTES, KINDS, IMAGE_KINDS, hashOf, checkIntegrity, kindOf, ensure, listGroups, createGroup, deleteGroup, saveGroups,
  addFile, getFile, removeFile, forStudent,
};
