'use strict';
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { pipeline } = require('stream/promises');
const db = require('./db');
const storage = require('./storage');

/**
 * المشروعات والمجموعات.
 *
 * - كل صف ليه مجموعات (الافتراضي 5 طلاب في المجموعة)، ولكل مجموعة اسم مشروع
 *   وسؤال رئيسي وأسئلة فرعية، ولكل طالب «المطلوب منه» نص حر.
 * - ملفات المشروع بتتخزن في القاعدة (bytea) لأن خطة Render المجانية مالهاش قرص
 *   دائم. الرفع بييجي base64 في JSON زي الكتب، والحد الأقصى صغير عشان السيرفر.
 */

// حد الرفع الكبير: الملفات بتترفع على أجزاء وتتخزن بره القاعدة.
// أقصى عدد طلبة يتضافوا للمجموعة في ضغطة واحدة
const MAX_MEMBERS_AT_ONCE = 6;
const MAX_BYTES = Number(process.env.PROJECT_MAX_MB || 200) * 1024 * 1024;
const CHUNK_BYTES = Number(process.env.PROJECT_CHUNK_MB || 4) * 1024 * 1024;
// الرفع القديم (base64 جوه JSON) بيفضل للحد الصغير ده بس
const INLINE_MAX_BYTES = Number(process.env.PROJECT_INLINE_MB || 8) * 1024 * 1024;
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
    await db.query("ALTER TABLE public.project_files ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT 'db'");
    await db.query('ALTER TABLE public.project_files ADD COLUMN IF NOT EXISTS gh_asset_id BIGINT');
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.project_uploads (
        id           TEXT PRIMARY KEY,
        user_id      INTEGER,
        class_id     INTEGER NOT NULL,
        group_id     INTEGER,
        title        TEXT NOT NULL DEFAULT '',
        file_name    TEXT NOT NULL DEFAULT '',
        mime_type    TEXT NOT NULL DEFAULT '',
        kind         TEXT NOT NULL DEFAULT '',
        total_bytes  BIGINT NOT NULL DEFAULT 0,
        chunk_size   INTEGER NOT NULL DEFAULT 0,
        total_chunks INTEGER NOT NULL DEFAULT 0,
        sha256       TEXT NOT NULL DEFAULT '',
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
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
    `SELECT g.*, (SELECT count(*)::int FROM users u WHERE u.group_id = g.id AND u.deleted_at IS NULL) AS members
       FROM public.project_groups g WHERE g.class_id = $1 ORDER BY g.sort, g.id`, [classId]
  );
  const members = await db.all(
    `SELECT u.id, u.code, u.name, u.group_id, u.group_task
       FROM users u WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.name`, [classId]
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
  const members = await db.all('SELECT id FROM users WHERE role = \'student\' AND deleted_at IS NULL AND class_id = $1', [classId]);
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

/** إضافة طلبة لمجموعة واحدة — من 1 لـ6 في المرة (طلب حسام). */
async function addMembers(classId, groupId, ids) {
  await ensure();
  const g = await db.one('SELECT id, class_id FROM public.project_groups WHERE id = $1', [groupId]);
  if (!g || Number(g.class_id) !== Number(classId)) throw new Error('المجموعة مش موجودة في الصف ده.');
  const clean = [].concat(ids || []).map(Number).filter((n) => n > 0).slice(0, MAX_MEMBERS_AT_ONCE);
  if (!clean.length) throw new Error('اختار طالب واحد على الأقل.');
  const r = await db.query(
    `UPDATE users SET group_id = $1
      WHERE id = ANY($2::int[]) AND role = 'student' AND deleted_at IS NULL AND class_id = $3`,
    [groupId, clean, classId]
  );
  const added = (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
  const rows = await db.all(
    `SELECT id, name, code FROM users
      WHERE id = ANY($1::int[]) AND role = 'student' AND deleted_at IS NULL AND class_id = $2
      ORDER BY name`, [clean, classId]
  );
  return { added, asked: clean.length, members: rows };
}

/** حفظ تلقائي لحقول المجموعة — بيحفظ الحقول اللي اتبعتت بس. */
async function saveGroupFields(classId, groupId, fields) {
  await ensure();
  const g = await db.one('SELECT id, class_id FROM public.project_groups WHERE id = $1', [groupId]);
  if (!g || Number(g.class_id) !== Number(classId)) throw new Error('المجموعة مش موجودة في الصف ده.');
  const sets = [];
  const vals = [];
  const put = (col, val, max) => {
    if (val === undefined || val === null) return;
    sets.push(col + ' = $' + (vals.length + 2));
    vals.push(String(val).slice(0, max));
  };
  put('name', fields.name, 80);
  put('project_title', fields.project_title, 160);
  put('main_question', fields.main_question, 400);
  put('sub_questions', fields.sub_questions, 2000);
  if (!sets.length) return { changed: 0 };
  await db.query(`UPDATE public.project_groups SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, [groupId].concat(vals));
  return { changed: sets.length };
}

/** حفظ تلقائي لـ«المطلوب من الطالب». */
async function saveMemberTask(classId, userId, task) {
  await ensure();
  const r = await db.query(
    `UPDATE users SET group_task = $2
      WHERE id = $1 AND role = 'student' AND deleted_at IS NULL AND class_id = $3`,
    [userId, String(task == null ? '' : task).slice(0, 300), classId]
  );
  return (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
}

/** شيل طالب من المجموعة (بيرجع «بدون مجموعة»، مش بيتمسح). */
async function removeMember(classId, groupId, userId) {
  await ensure();
  const r = await db.query(
    `UPDATE users SET group_id = NULL
      WHERE id = $1 AND group_id = $2 AND role = 'student' AND deleted_at IS NULL AND class_id = $3`,
    [userId, groupId, classId]
  );
  return (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
}

async function addFile({ classId, groupId, title, filename, mime, data }) {
  await ensure();
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data || ''), 'base64');
  if (!buf.length) throw new Error('الملف فاضي.');
  if (buf.length > INLINE_MAX_BYTES) throw new Error(`الملف أكبر من ${Math.round(INLINE_MAX_BYTES / 1048576)} ميجا — ارفعه من شاشة الرفع الكبير.`);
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

/** ---------------- الرفع على أجزاء ---------------- */

function uploadDir(id) {
  return path.join(storage.tmpRoot(), id);
}

function chunkPath(id, index) {
  return path.join(uploadDir(id), String(index).padStart(4, '0') + '.part');
}

/** بيبدأ جلسة رفع: بنسجّل البيانات في القاعدة وبنعمل مجلد فاضي للأجزاء. */
async function startUpload({ userId, classId, groupId, title, filename, mime, totalBytes, totalChunks, sha256 }) {
  await ensure();
  const bytes = Number(totalBytes) || 0;
  if (!bytes) throw new Error('حجم الملف مش معروف.');
  if (bytes > MAX_BYTES) throw new Error(`الملف أكبر من الحد (${Math.round(MAX_BYTES / 1048576)} ميجا).`);
  const kind = kindOf(filename);
  if (!kind) throw new Error('نوع الملف مش مدعوم. المسموح: PDF، PowerPoint، HTML، ZIP، صور JPG/PNG/WEBP.');
  const size = Math.min(CHUNK_BYTES, bytes);
  const chunks = Math.max(1, Math.ceil(bytes / size));
  const id = crypto.randomUUID();
  await fsp.mkdir(uploadDir(id), { recursive: true });
  await db.query(
    `INSERT INTO public.project_uploads (id, user_id, class_id, group_id, title, file_name, mime_type, kind, total_bytes, chunk_size, total_chunks, sha256)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, userId || null, classId, groupId || null, String(title || '').trim().slice(0, 160),
      String(filename || 'file').slice(0, 160), String(mime || '').slice(0, 120) || KINDS[kind].mime,
      kind, bytes, size, chunks, String(sha256 || '').toLowerCase()]
  );
  return { uploadId: id, chunkBytes: size, totalChunks: chunks };
}

async function getUpload(id) {
  await ensure();
  return db.one('SELECT * FROM public.project_uploads WHERE id = $1', [String(id || '')]);
}

/** بيستقبل جزء واحد. آمن لو العميل عاد وأعاد نفس الجزء (idempotent). */
async function putChunk(id, index, buffer) {
  const session = await getUpload(id);
  if (!session) throw new Error('جلسة الرفع مش موجودة — ابدأ الرفع من الأول.');
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= Number(session.total_chunks)) throw new Error('رقم الجزء غلط.');
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (!buf.length) throw new Error('الجزء فاضي.');
  const expected = i === Number(session.total_chunks) - 1
    ? Number(session.total_bytes) - Number(session.chunk_size) * i
    : Number(session.chunk_size);
  if (buf.length !== expected) throw new Error(`حجم الجزء ${buf.length} مش ${expected}.`);
  await fsp.mkdir(uploadDir(id), { recursive: true });
  const target = chunkPath(id, i);
  await fsp.writeFile(target + '.tmp', buf);
  await fsp.rename(target + '.tmp', target);
  const done = (await fsp.readdir(uploadDir(id))).filter((f) => f.endsWith('.part')).length;
  return { received: done, total: Number(session.total_chunks) };
}

async function cleanupUpload(id) {
  await fsp.rm(uploadDir(id), { recursive: true, force: true }).catch(() => {});
  await db.query('DELETE FROM public.project_uploads WHERE id = $1', [String(id || '')]).catch(() => {});
}

/** بيجمّع الأجزاء، بيتأكد من البصمة، بيرفع للمخزن، وبعدها بس بيسجّل الملف للطلبة. */
async function finishUpload(id) {
  const session = await getUpload(id);
  if (!session) throw new Error('جلسة الرفع مش موجودة — ابدأ الرفع من الأول.');
  const total = Number(session.total_chunks);
  const files = (await fsp.readdir(uploadDir(id)).catch(() => [])).filter((f) => f.endsWith('.part'));
  if (files.length !== total) throw new Error(`ناقص أجزاء: وصل ${files.length} من ${total}.`);

  const assembled = path.join(uploadDir(id), 'full.bin');
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const out = fs.createWriteStream(assembled);
  for (let i = 0; i < total; i += 1) {
    const part = await fsp.readFile(chunkPath(id, i));
    bytes += part.length;
    hash.update(part);
    if (!out.write(part)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((resolve, reject) => { out.end((err) => (err ? reject(err) : resolve())); });

  if (bytes !== Number(session.total_bytes)) {
    await cleanupUpload(id);
    throw new Error(`حجم الملف بعد التجميع ${bytes} مش ${session.total_bytes}.`);
  }
  const digest = hash.digest('hex');
  if (session.sha256 && session.sha256 !== digest) {
    await cleanupUpload(id);
    throw new Error('بصمة الملف مش مطابقة — الملف اتخرّب في الطريق. جرّب ترفعه تاني.');
  }
  if (!storage.enabled()) {
    await cleanupUpload(id);
    throw new Error('التخزين الخارجي مش مضبوط على السيرفر — كلّم المطور.');
  }

  const asset = await storage.putFile(assembled, `${id.slice(0, 8)}-${session.file_name}`, session.mime_type);
  const row = await db.one(
    `INSERT INTO public.project_files (class_id, group_id, title, file_name, mime_type, kind, byte_size, sha256, storage, gh_asset_id, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'gh',$9,$10) RETURNING id`,
    [session.class_id, session.group_id || null, session.title || session.file_name, session.file_name,
      session.mime_type, session.kind, bytes, digest, asset.assetId, Buffer.alloc(0)]
  );
  await cleanupUpload(id);
  return { id: row.id, kind: session.kind, bytes, sha256: digest };
}

/** تنضيف جلسات قديمة (ساعات) — بتتنادى مع أي رفع جديد. */
async function sweepUploads() {
  await ensure();
  const old = await db.all("SELECT id FROM public.project_uploads WHERE created_at < now() - interval '6 hours'");
  for (const row of old) await cleanupUpload(row.id);
}

module.exports = {
  MAX_BYTES, CHUNK_BYTES, INLINE_MAX_BYTES, KINDS, IMAGE_KINDS, hashOf, checkIntegrity, kindOf,
  startUpload, getUpload, putChunk, finishUpload, cleanupUpload, sweepUploads, ensure, listGroups, createGroup, deleteGroup, saveGroups,
  addFile, getFile, removeFile, forStudent, addMembers, removeMember, MAX_MEMBERS_AT_ONCE, saveGroupFields, saveMemberTask,
};
