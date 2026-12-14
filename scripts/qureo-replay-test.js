'use strict';
/**
 * أداة اختبار فقط (مش جزء من التشغيل): بتعيد تشغيل ردود QUREO محفوظة من المتصفح
 * بدل الشبكة، عشان نتأكد إن القراءة والتحديث صح من غير ما نضرب QUREO تاني.
 *
 *   QUREO_ENC_KEY=... node scripts/qureo-replay-test.js --dir /tmp/captures --limit 3
 *
 * كل ملف في المجلد اسمه كود QUREO (مثال 476049854.json) وفيه:
 *   {course_code, section_id, chapters_total, chapters_done, diamonds, raw_chapters:[{id,done,started,diamond,best}]}
 */
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const sync = require('../src/qureo-sync');

const dir = (() => {
  const i = process.argv.indexOf('--dir');
  return i === -1 ? '/tmp/captures' : process.argv[i + 1];
})();
const limitArg = (() => {
  const i = process.argv.indexOf('--limit');
  return i === -1 ? 3 : Number(process.argv[i + 1]);
})();

const captures = new Map();
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.json')) continue;
  captures.set(f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
console.log(`محفوظات: ${captures.size}`);

const API = 'https://me-tp.qureo.education';
let current = null; // capture الخاص بالطالب اللي بيدخل دلوقتي

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('/oauth2/password-login')) {
    const body = JSON.parse(opts.body || '{}');
    const cap = captures.get(String(body.student_id));
    if (!cap) return json({ error: 'password_mismatch' }, 401);
    current = cap;
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'sid=replay; Path=/' } });
  }
  if (u === API + '/api/study/students/me') return json({ course_code: current.course_code, id: 'replay' });
  if (u === API + '/api/study/courses/' + current.course_code) return json({ basic_section: { id: current.section_id } });
  if (u === API + '/api/study/sections/' + current.section_id) {
    return json({ chapters: Array.from({ length: current.chapters_total }, (_, i) => ({ id: i + 1 })) });
  }
  if (u === API + '/api/study/students/sections/' + current.section_id + '/chapters') {
    return json(current.raw_chapters.map((c) => ({
      chapter_id: c.id, completed_at: c.done, started_at: c.started, diamond: c.diamond, best_correct_count: c.best,
    })));
  }
  if (u === API + '/api/study/students/courses/' + current.course_code + '/diamond') return json(current.diamonds);
  return json({ error: 'not_found', path: u }, 404);
};

(async () => {
  await db.init();
  const report = await sync.runSync({ limit: limitArg, trigger: 'cli', delayMs: 0 });
  console.log(JSON.stringify(report, null, 2));
  const rows = await db.all(
    `SELECT u.code, q.chapters_done, q.chapters_total, q.diamonds, q.diamonds_total, q.status, q.last_activity, q.section_id, q.course_code, q.sync_error
       FROM users u JOIN qureo_progress q ON q.student_id = u.id
      WHERE u.code = ANY($1) ORDER BY u.code`,
    [report.report.map((r) => r.code)]
  );
  for (const r of rows) {
    const cap = captures.get(String((await db.one('SELECT qureo_username FROM users WHERE code = $1', [r.code])).qureo_username));
    const expected = cap ? `${cap.chapters_done}/${cap.chapters_total} · ${cap.diamonds}` : '—';
    const got = `${r.chapters_done}/${r.chapters_total} · ${r.diamonds}`;
    console.log(`${r.code}  got ${got}  expected ${expected}  ${got === expected ? 'OK' : 'MISMATCH'}  last=${r.last_activity ? new Date(r.last_activity).toISOString() : '—'}`);
  }
  await db.end();
})();
