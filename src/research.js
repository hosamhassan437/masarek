'use strict';
const db = require('./db');

/**
 * المشروع البحثي — البرمجة والذكاء الاصطناعي.
 *
 * قسم مستقل تمامًا عن المسارات ومجموعات المشروعات القديمة:
 * جدولين لوحدهم (مشروع + أعضاؤه)، ومفيش أي عمود مشترك مع users غير المعرّف.
 * المشروع ليه اسم وسؤال رئيسي وخمس خانات أسئلة فرعية (المعلم هو اللي بيكتبها).
 */

const SUB_SLOTS = 5;

let ready = null;
function ensure() {
  if (ready) return ready;
  ready = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.research_projects (
        id            SERIAL PRIMARY KEY,
        class_id      INTEGER REFERENCES public.classes(id) ON DELETE CASCADE,
        group_name    TEXT NOT NULL DEFAULT '',
        name          TEXT NOT NULL DEFAULT '',
        main_question TEXT NOT NULL DEFAULT '',
        q1            TEXT NOT NULL DEFAULT '',
        q2            TEXT NOT NULL DEFAULT '',
        q3            TEXT NOT NULL DEFAULT '',
        q4            TEXT NOT NULL DEFAULT '',
        q5            TEXT NOT NULL DEFAULT '',
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.research_project_members (
        project_id INTEGER NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
        user_id    INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        PRIMARY KEY (project_id, user_id)
      )`);
    await db.query("ALTER TABLE public.research_projects ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT ''");
    await db.query('CREATE INDEX IF NOT EXISTS research_members_user_idx ON public.research_project_members (user_id)');
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

function cleanText(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max || 2000);
}

function subQuestionsFrom(body) {
  const out = [];
  for (let i = 1; i <= SUB_SLOTS; i++) out.push(cleanText(body['q' + i], 600));
  return out;
}

async function listProjects(classId) {
  await ensure();
  const projects = await db.all(
    `SELECT * FROM public.research_projects WHERE class_id = $1 ORDER BY id`, [classId]
  );
  const members = await db.all(
    `SELECT m.project_id, u.id, u.name, u.code
       FROM public.research_project_members m
       JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
      WHERE m.project_id = ANY($1::int[])
      ORDER BY u.name`, [projects.map((p) => p.id)]
  );
  projects.forEach((p) => {
    p.subs = [p.q1, p.q2, p.q3, p.q4, p.q5];
    p.members = members.filter((m) => m.project_id === p.id);
  });
  return projects;
}

async function listStudents(classId) {
  await ensure();
  return db.all(
    `SELECT u.id, u.code, u.name,
            (SELECT p.name FROM public.research_project_members m
               JOIN public.research_projects p ON p.id = m.project_id
              WHERE m.user_id = u.id ORDER BY p.id LIMIT 1) AS project_name,
            (SELECT p.group_name FROM public.research_project_members m
               JOIN public.research_projects p ON p.id = m.project_id
              WHERE m.user_id = u.id ORDER BY p.id LIMIT 1) AS group_name
       FROM users u
      WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1
      ORDER BY u.name`, [classId]
  );
}

async function saveMembers(projectId, classId, ids) {
  const clean = [].concat(ids || []).map(Number).filter((n) => n > 0);
  await db.query('DELETE FROM public.research_project_members WHERE project_id = $1', [projectId]);
  if (!clean.length) return 0;
  const r = await db.query(
    `INSERT INTO public.research_project_members (project_id, user_id)
     SELECT $1, u.id FROM users u
      WHERE u.id = ANY($2::int[]) AND u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $3
     ON CONFLICT DO NOTHING`, [projectId, clean, classId]
  );
  return (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
}

async function createProject(classId, body) {
  await ensure();
  const name = cleanText(body.name, 160);
  if (!name) throw new Error('اكتب اسم المشروع الأول.');
  const main = cleanText(body.main_question, 600);
  const subs = subQuestionsFrom(body || {});
  const groupName = cleanText(body.group_name, 120);
  const row = await db.one(
    `INSERT INTO public.research_projects (class_id, group_name, name, main_question, q1, q2, q3, q4, q5)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [classId, groupName, name, main, subs[0], subs[1], subs[2], subs[3], subs[4]]
  );
  const count = await saveMembers(row.id, classId, body.member_ids);
  return { id: row.id, name, members: count };
}

async function updateProject(id, classId, body) {
  await ensure();
  const name = cleanText(body.name, 160);
  if (!name) throw new Error('اسم المشروع مينفعش يبقى فاضي.');
  const subs = subQuestionsFrom(body || {});
  const r = await db.query(
    `UPDATE public.research_projects
        SET group_name = $3, name = $4, main_question = $5, q1 = $6, q2 = $7, q3 = $8, q4 = $9, q5 = $10, updated_at = now()
      WHERE id = $1 AND class_id = $2`,
    [id, classId, cleanText(body.group_name, 120), name, cleanText(body.main_question, 600), subs[0], subs[1], subs[2], subs[3], subs[4]]
  );
  if (!r || !r.rowCount) throw new Error('المشروع مش موجود في الصف ده.');
  const count = await saveMembers(id, classId, body.member_ids);
  return { id, name, members: count };
}

async function deleteProject(id, classId) {
  await ensure();
  const r = await db.query('DELETE FROM public.research_projects WHERE id = $1 AND class_id = $2', [id, classId]);
  return (r && (r.rowCount || (r.rows && r.rows.length))) || 0;
}

module.exports = { ensure, SUB_SLOTS, listProjects, listStudents, createProject, updateProject, deleteProject };
