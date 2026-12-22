'use strict';
const db = require('./db');
const projects = require('./projects');

/**
 * المشروع البحثي — البرمجة والذكاء الاصطناعي.
 *
 * المصدر واحد: جدول مجموعات المشروعات `public.project_groups` (نفس اللي بيظهر في
 * قسم المسارات ← «المجموعات والمشروعات»). القسم ده واجهة تانية على نفس الصفوف:
 *   name           = اسم المجموعة
 *   project_title  = اسم المشروع
 *   main_question  = السؤال الرئيسي
 *   sub_questions  = الخمس أسئلة الفرعية (كل سؤال في سطر)
 *   track_id       = المسار (الافتراضي: مسار الهندسة وعلوم الحاسب)
 * والأعضاء في users.group_id (الطالب في مجموعة واحدة).
 *
 * مفيش جدول موازي ومفيش نسخ — أي حفظ من هنا بيظهر على طول في قسم المسارات والعكس.
 */

const SUB_SLOTS = 5;
const DEFAULT_TRACK_NAME = 'مسار الهندسة وعلوم الحاسب';

let ready = null;
function ensure() {
  if (ready) return ready;
  ready = (async () => {
    await projects.ensure();
    await db.query(
      'ALTER TABLE public.project_groups ADD COLUMN IF NOT EXISTS track_id INTEGER REFERENCES public.tracks(id) ON DELETE SET NULL'
    );
    // المشروعات البحثية دي بتاعة مسار الهندسة وعلوم الحاسب — أي صف قديم من غير مسار بياخده
    const def = await defaultTrackId();
    if (def) await db.query('UPDATE public.project_groups SET track_id = $1 WHERE track_id IS NULL', [def]);
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

async function listTracks() {
  await ensure();
  return db.all('SELECT id, name, sort FROM public.tracks ORDER BY sort, id');
}

async function defaultTrackId() {
  const t = await db.one('SELECT id FROM public.tracks WHERE name = $1', [DEFAULT_TRACK_NAME]);
  if (t) return t.id;
  const first = await db.one('SELECT id FROM public.tracks ORDER BY sort, id LIMIT 1');
  return first ? first.id : null;
}

function cleanText(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max || 2000);
}

/** الخمس أسئلة: بنقرأهم من الخانات، وبنخزنهم في عمود واحد سطر لكل سؤال. */
function subsFromBody(body) {
  const out = [];
  for (let i = 1; i <= SUB_SLOTS; i++) out.push(cleanText(body['q' + i], 600));
  return out;
}

function subsToText(list) {
  return [].concat(list || []).map((s) => cleanText(s, 600)).filter(Boolean).slice(0, SUB_SLOTS).join('\n');
}

function textToSubs(text) {
  const parts = String(text || '')
    .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    .split('\n').map((s) => s.trim()).filter(Boolean).slice(0, SUB_SLOTS);
  const out = [];
  for (let i = 0; i < SUB_SLOTS; i++) out.push(parts[i] || '');
  return out;
}

/** كل المشاريع (أو مشاريع صف واحد لو اتبعت classId). */
async function listProjects(classId) {
  await ensure();
  const params = [];
  let where = '';
  if (classId) { params.push(classId); where = 'WHERE g.class_id = $1'; }
  const rows = await db.all(
    `SELECT g.*, c.name AS class_name, t.name AS track_name, t.sort AS track_sort
       FROM public.project_groups g
       LEFT JOIN classes c ON c.id = g.class_id
       LEFT JOIN public.tracks t ON t.id = g.track_id
       ${where}
      ORDER BY COALESCE(t.sort, 999), g.sort, g.id`, params
  );
  const members = await db.all(
    `SELECT u.id, u.code, u.name, u.group_id
       FROM users u
      WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.group_id IS NOT NULL
      ORDER BY u.name`
  );
  rows.forEach((p) => {
    p.group_name = p.name;
    p.name = p.project_title;
    p.subs = textToSubs(p.sub_questions);
    p.members = members.filter((m) => m.group_id === p.id);
  });
  return rows;
}

/** طلبة الصف + مجموعة كل طالب واسم مشروعه. */
async function listStudents(classId) {
  await ensure();
  const rows = await db.all(
    `SELECT u.id, u.code, u.name, g.name AS group_name, g.project_title AS project_title
       FROM users u
       LEFT JOIN public.project_groups g ON g.id = u.group_id
      WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1
      ORDER BY u.name`, [classId]
  );
  rows.forEach((r) => { r.project_name = r.project_title || r.group_name || ''; });
  return rows;
}

/** أعضاء المجموعة: الطالب في مجموعة واحدة، فاللي بيتشال من التحديد بيخرج من المجموعة. */
async function saveMembers(groupId, classId, ids) {
  const clean = [].concat(ids || []).map(Number).filter((n) => n > 0);
  await db.query(
    `UPDATE users SET group_id = NULL WHERE group_id = $1 AND NOT (id = ANY($2::int[]))`,
    [groupId, clean.length ? clean : [0]]
  );
  if (!clean.length) return 0;
  const r = await db.query(
    `UPDATE users SET group_id = $1
      WHERE id = ANY($2::int[]) AND role = 'student' AND deleted_at IS NULL AND class_id = $3`,
    [groupId, clean, classId]
  );
  return (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
}

async function createProject(classId, body) {
  await ensure();
  const title = cleanText(body.name, 160);
  if (!title) throw new Error('اكتب اسم المشروع الأول.');
  const groupName = cleanText(body.group_name, 80) || title;
  const trackId = Number(body.track_id) || (await defaultTrackId());
  const created = await projects.createGroup(classId, groupName);
  if (trackId) await db.query('UPDATE public.project_groups SET track_id = $2 WHERE id = $1', [created.id, trackId]);
  const count = await saveMembers(created.id, classId, body.member_ids);
  await db.query(
    `UPDATE public.project_groups
        SET project_title = $2, main_question = $3, sub_questions = $4, updated_at = now()
      WHERE id = $1`,
    [created.id, title, cleanText(body.main_question, 600), subsToText(subsFromBody(body || {}))]
  );
  return { id: created.id, name: title, members: count };
}

async function updateProject(id, classId, body) {
  await ensure();
  const title = cleanText(body.name, 160);
  if (!title) throw new Error('اسم المشروع مينفعش يبقى فاضي.');
  const groupName = cleanText(body.group_name, 80) || title;
  const trackId = Number(body.track_id) || (await defaultTrackId());
  const r = await db.query(
    `UPDATE public.project_groups
        SET name = $2, project_title = $3, main_question = $4, sub_questions = $5,
            track_id = $6, updated_at = now()
      WHERE id = $1`,
    [id, groupName, title, cleanText(body.main_question, 600), subsToText(subsFromBody(body || {})), trackId]
  );
  if (!r || !r.rowCount) throw new Error('المشروع مش موجود.');
  const row = await db.one('SELECT class_id FROM public.project_groups WHERE id = $1', [id]);
  const count = await saveMembers(id, row.class_id, body.member_ids);
  return { id, name: title, members: count };
}

async function deleteProject(id) {
  await ensure();
  await projects.deleteGroup(id);
  return 1;
}

/** للمسارات: المشاريع مجموعة تحت كل مسار. */
async function byTrack() {
  const rows = await listProjects(null);
  const tracks = await listTracks();
  return tracks.map((t) => ({
    track_id: t.id,
    track_name: t.name,
    projects: rows.filter((p) => Number(p.track_id) === Number(t.id)),
  })).filter((t) => t.projects.length);
}

module.exports = {
  ensure, SUB_SLOTS, DEFAULT_TRACK_NAME,
  listTracks, defaultTrackId, listProjects, listStudents,
  createProject, updateProject, deleteProject, byTrack,
};
