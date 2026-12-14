'use strict';
/**
 * اختبار سريع للمنصة (بيشتغل على سيرفر شغال).
 * الاستخدام: BASE=http://localhost:3000 ADMIN_PASSWORD=... node scripts/smoke-test.js
 */
const BASE = process.env.BASE || 'http://localhost:3000';
const ADMIN_CODE = process.env.ADMIN_CODE || 'HOSAM';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name, extra === undefined ? '' : String(extra).slice(0, 200)); }
}

function jar() {
  const cookies = new Map();
  return {
    header() { return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); },
    absorb(res) {
      const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of raw) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const k = pair.slice(0, i).trim();
        const v = pair.slice(i + 1).trim();
        if (v === '' || /Max-Age=0/i.test(c)) cookies.delete(k);
        else cookies.set(k, v);
      }
    },
  };
}

async function req(session, method, path, form) {
  const headers = {};
  if (session) headers.cookie = session.header();
  let body;
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' });
  if (session) session.absorb(res);
  const text = res.status >= 300 && res.status < 400 ? '' : await res.text();
  return { status: res.status, location: res.headers.get('location'), text };
}

function csrfFrom(html) {
  const m = /name="_csrf" value="([^"]+)"/.exec(html);
  return m ? m[1] : '';
}

(async () => {
  const anon = jar();
  let r = await req(anon, 'GET', '/healthz');
  check('healthz', r.status === 200, r.status);
  r = await req(anon, 'GET', '/login');
  check('login page', r.status === 200 && r.text.includes('كود الطالب'), r.status);
  r = await req(anon, 'GET', '/');
  check('anon redirected to /login', r.status === 302 && r.location === '/login', `${r.status} ${r.location}`);

  /* ------- المعلم ------- */
  const admin = jar();
  r = await req(admin, 'POST', '/login', { code: ADMIN_CODE, password: 'wrong-password' });
  check('wrong password rejected', r.status === 401, r.status);
  r = await req(admin, 'POST', '/login', { code: ADMIN_CODE, password: ADMIN_PASSWORD });
  check('admin login', r.status === 302 && r.location === '/admin', `${r.status} ${r.location}`);
  r = await req(admin, 'GET', '/admin');
  check('admin dashboard', r.status === 200 && r.text.includes('لوحة المعلم'), r.status);
  const csrf = csrfFrom(r.text);
  check('csrf token present', csrf.length > 10, csrf);
  check('design layer applied', r.text.includes('msk2-hero') && r.text.includes('msk2-tabs'), r.text.slice(0, 120));

  r = await req(admin, 'GET', '/admin/students');
  check('students list has S1-01', r.text.includes('S1-01'));
  check('students list has S2-62', r.text.includes('S2-62'));

  r = await req(admin, 'GET', '/admin/accounts');
  const rows = r.text.split('<div class="msk2-card msk2-row-card"').slice(1).map((block) => {
    const code = /<span class="code">([^<]+)</.exec(block);
    const pw = /<span class="pw">([^<]*)</.exec(block);
    const name = /<h3 class="msk2-h3">([^<]+)/.exec(block);
    return code ? [code[1].trim(), name ? name[1].trim() : '', pw ? pw[1].trim() : ''] : null;
  }).filter(Boolean);
  check('accounts sheet parsed', rows.length === 95, rows.length);
  const first = rows.find((x) => x[0] === 'S1-01');
  const second = rows.find((x) => x[0] === 'S1-02');
  const studentCode = first ? first[0] : 'S1-01';
  const studentPw = first ? first[2] : '';

  /* ------- امتحان + رصد درجات ------- */
  r = await req(admin, 'GET', '/admin/exams');
  check('exams page', r.status === 200 && r.text.includes('امتحان شهر ديسمبر'), r.status);
  const firstClass = /<option value="(\d+)">أولى ثانوي/.exec(r.text);
  const classId = firstClass ? firstClass[1] : '1';
  let ecsrf = csrfFrom(r.text);
  r = await req(admin, 'POST', '/admin/exams', {
    _csrf: ecsrf, title: 'اختبار رصد الدرجات', class_id: classId, subject: 'البرمجة',
    exam_date: '2026-12-15', max_score: '20', status: 'تم', details: 'اختبار آلي',
  });
  check('exam created', r.status === 302, r.status);

  r = await req(admin, 'GET', '/admin/exams');
  check('exam listed', r.text.includes('اختبار رصد الدرجات'));
  const examRow = /اختبار رصد الدرجات[\s\S]{0,900}?\/admin\/exams\/(\d+)\/grades/.exec(r.text);
  check('new exam has grades link', !!examRow, r.text.length);

  if (examRow) {
    const examId = examRow[1];
    r = await req(admin, 'GET', `/admin/exams/${examId}/grades`);
    const gcsrf = csrfFrom(r.text);
    const ids = [...r.text.matchAll(/name="score_(\d+)"/g)].map((m) => m[1]);
    check('grades form lists class students', ids.length === 33, ids.length);
    const form = { _csrf: gcsrf };
    if (ids[0]) form[`score_${ids[0]}`] = '17.5';
    if (ids[1]) form[`score_${ids[1]}`] = '14';
    r = await req(admin, 'POST', `/admin/exams/${examId}/grades`, form);
    check('grades saved', r.status === 302, r.status);
    r = await req(admin, 'GET', `/admin/exams/${examId}/grades`);
    check('grade persisted', r.text.includes('17.5'), 'not found');
  }

  /* ------- مواعيد ومنهج وكشف ------- */
  r = await req(admin, 'GET', '/admin/dates');
  let dcsrf = csrfFrom(r.text);
  r = await req(admin, 'POST', '/admin/dates', { _csrf: dcsrf, title: 'موعد تجريبي للاختبار', event_date: '2027-04-10', kind: 'جلسة', class_id: classId });
  check('date created', r.status === 302, r.status);
  r = await req(admin, 'GET', '/admin/dates');
  check('date listed', r.text.includes('موعد تجريبي للاختبار'));

  // تحديث أسماء الطلاب من قائمة
  r = await req(admin, 'GET', '/admin/students/names');
  check('names page opens', r.status === 200 && r.text.includes('معاينة التغييرات'), r.status);
  const secondClass = /<option value="(\d+)"[^>]*>ثانية ثانوي/.exec(r.text);
  const secondId = secondClass ? secondClass[1] : '2';
  const ncsrf = csrfFrom(r.text);
  const stamp = String(Date.now()).slice(-6);
  const listText = `S2-01 اسم اختبار أول ${stamp}\nS2-02 اسم اختبار تاني ${stamp}`;
  r = await req(admin, 'POST', '/admin/students/names', { _csrf: ncsrf, class_id: secondId, names: listText, mode: 'preview' });
  check('names preview shows changes', r.text.includes('اسم اختبار أول ' + stamp) && r.text.includes('هيتغيّر'), 'preview missing');
  r = await req(admin, 'GET', '/admin/students?q=S2-01');
  check('names preview does not save', !r.text.includes(stamp), 'preview leaked into db');
  r = await req(admin, 'POST', '/admin/students/names', { _csrf: ncsrf, class_id: secondId, names: listText, mode: 'apply' });
  check('names apply redirects', r.status === 302, r.status);
  r = await req(admin, 'GET', '/admin/students?q=S2-01');
  check('names applied to db', r.text.includes(stamp), 'not saved');
  r = await req(admin, 'GET', '/admin/students/names?class=' + secondId);
  check('names page lists codes', r.text.includes('S2-62'), 'codes missing');

  r = await req(admin, 'POST', '/admin/students/names', { _csrf: ncsrf, class_id: secondId, names: 'S2-03\nS2-04', mode: 'preview' });
  check('names bare code ignored', r.text.includes('من غير اسم'), 'no problem reported');
  r = await req(admin, 'POST', '/admin/students/names', { _csrf: ncsrf, class_id: secondId, names: 'اسم ترتيب أول\nاسم ترتيب تاني', mode: 'preview' });
  check('names positional by order', r.text.includes('S2-01') && r.text.includes('اسم ترتيب أول') && r.text.includes('اسم ترتيب تاني'), 'positional mapping missing');

  r = await req(admin, 'GET', '/admin/courses');
  check('courses page', r.status === 200 && r.text.includes('الثقافة المالية'), r.status);
  /* ------- مواد كل فصل (إعداد في القاعدة) ------- */
  const s2row = rows.find((x) => x[0] === 'S2-01');
  const s1stu = jar();
  await req(s1stu, 'POST', '/login', { code: studentCode, password: studentPw });
  let r1 = await req(s1stu, 'GET', '/');
  check('S1 home hides financial literacy', !r1.text.includes('الثقافة المالية') && !r1.text.includes('SPRIX'), 'finance visible');
  r1 = await req(s1stu, 'GET', '/curriculum');
  check('S1 curriculum hides financial literacy', !r1.text.includes('الثقافة المالية') && !r1.text.includes('SPRIX'), 'finance visible');
  r1 = await req(s1stu, 'GET', '/progress');
  check('S1 progress shows QUREO only', r1.text.includes('QUREO') && !r1.text.includes('الثقافة المالية'), 'bad cards');

  const s2stu = jar();
  if (s2row) await req(s2stu, 'POST', '/login', { code: s2row[0], password: s2row[2] });
  r1 = await req(s2stu, 'GET', '/');
  check('S2 home shows both subject cards', r1.text.includes('البرمجة والذكاء الاصطناعي') && r1.text.includes('الثقافة المالية') && r1.text.includes('SPRIX'), 'missing subject card');

  r1 = await req(admin, 'GET', '/admin/courses');
  check('admin subjects config shown', r1.text.includes('مواد كل فصل (إعداد)') && r1.text.includes('name="enabled"'), 'no config');
  const subCsrf = csrfFrom(r1.text);

  r1 = await req(admin, 'GET', '/admin/students?q=S2-01');
  const sid = /\/admin\/students\/(\d+)"/.exec(r1.text);
  if (sid) {
    r1 = await req(admin, 'GET', `/admin/students/${sid[1]}`);
    check('admin student page has SPRIX progress form', r1.text.includes('تقدّم الثقافة المالية'), 'no form');
    const pc = csrfFrom(r1.text);
    r1 = await req(admin, 'POST', `/admin/students/${sid[1]}/subject/sprix`, { _csrf: pc, done: '12', total: '135', status: 'جارٍ', note: 'SPRIX' });
    check('subject progress saved', r1.status === 302, r1.status);
    r1 = await req(s2stu, 'GET', '/');
    check('S2 sees SPRIX progress 12/135', r1.text.includes('135') && /12\s*<small>\/135/.test(r1.text), 'progress missing');
  }

  r1 = await req(admin, 'POST', '/admin/courses/subjects', { _csrf: subCsrf, class_id: secondId, enabled: 'qureo' });
  check('subject toggle saved', r1.status === 302, r1.status);
  r1 = await req(s2stu, 'GET', '/');
  check('S2 loses financial literacy when disabled', !r1.text.includes('الثقافة المالية'), 'still visible');
  r1 = await req(s2stu, 'GET', '/curriculum');
  check('S2 curriculum loses finance course too', !r1.text.includes('الثقافة المالية'), 'still visible');
  r1 = await req(admin, 'POST', '/admin/courses/subjects', { _csrf: subCsrf, class_id: secondId, enabled: 'qureo,sprix' });
  check('subject toggle back on', r1.status === 302, r1.status);
  r1 = await req(s2stu, 'GET', '/');
  check('finance back after re-enable', r1.text.includes('الثقافة المالية'), 'not back');

  /* ------- تقدم الطلاب ومزامنة QUREO ------- */
  r = await req(admin, 'GET', '/admin/progress');
  check('progress page opens', r.status === 200 && r.text.includes('تقدم الطلاب'), r.status);
  check('progress page lists students', r.text.includes('S2-62'), 'no students');

  const syncNoToken = await fetch(BASE + '/api/qureo/sync', { method: 'POST' });
  check('sync endpoint needs token', syncNoToken.status === 401 || syncNoToken.status === 503, syncNoToken.status);
  if (process.env.SYNC_TOKEN) {
    const noTok = await fetch(BASE + '/api/qureo/credentials');
    check('credentials endpoint needs token', noTok.status === 401, noTok.status);
    const creds = await fetch(BASE + '/api/qureo/credentials?token=' + encodeURIComponent(process.env.SYNC_TOKEN));
    const credsBody = await creds.json();
    check('credentials endpoint answers with token', creds.status === 200 && typeof credsBody.count === 'number', creds.status);
    const imp = await fetch(BASE + '/api/qureo/credentials', {
      method: 'POST',
      headers: { 'x-sync-token': process.env.SYNC_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: 'كود مسارك,كود الطالب,الاسم,كلمة مرور QUREO\nS1-01,476049854,ابراهيم,testpass1\n' }),
    });
    const impBody = await imp.json();
    check('credentials import works', imp.status === 200 && impBody.saved === 1, imp.status + ' ' + JSON.stringify(impBody));
    const res = await fetch(BASE + '/api/qureo/results', {
      method: 'POST',
      headers: { 'x-sync-token': process.env.SYNC_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId: 'smoke', results: [{ code: 'S1-01', ok: true, chapters_done: 7, chapters_total: 42, diamond: 35, diamond_total: 210, last_activity: '2026-12-01T00:00:00.000Z' }] }),
    });
    const resBody = await res.json();
    check('results endpoint applies numbers', res.status === 200 && resBody.updated === 1, res.status + ' ' + JSON.stringify(resBody));
    const after = await req(admin, 'GET', '/admin/progress?q=S1-01');
    check('synced numbers show on progress page', after.text.includes('7 / 42'), 'not shown');
  }
  if (process.env.SYNC_TOKEN) {
    const bad = await fetch(BASE + '/api/qureo/sync', { method: 'POST', headers: { 'x-sync-token': 'nope' } });
    check('sync endpoint rejects wrong token', bad.status === 401, bad.status);
    const good = await fetch(BASE + '/api/qureo/sync?limit=1', { method: 'POST', headers: { 'x-sync-token': process.env.SYNC_TOKEN } });
    const body = await good.json();
    check('sync endpoint runs with token', good.status === 200 && typeof body.ok === 'number', good.status + ' ' + JSON.stringify(body).slice(0, 120));
  }

  r = await req(admin, 'GET', '/admin/accounts.csv');
  check('csv export', r.status === 200 && r.text.includes('S1-01'));
  r = await req(admin, 'POST', '/admin/dates', { title: 'بدون توكن', event_date: '2027-04-10' });
  check('csrf blocks post', r.status === 403, r.status);

  /* ------- الطالب ------- */
  const stu = jar();
  r = await req(stu, 'POST', '/login', { code: studentCode, password: studentPw });
  check('student login', r.status === 302 && r.location === '/', `${r.status} ${r.location}`);
  r = await req(stu, 'GET', '/');
  check('student home right after login (no forced change)', r.status === 200 && r.text.includes('أهلًا'), r.status);
  r = await req(stu, 'GET', '/password');
  check('student cannot open change-password page', r.status === 302 && r.location === '/', `${r.status} ${r.location}`);
  for (const path of ['/curriculum', '/dates', '/exams', '/progress', '/qureo']) {
    r = await req(stu, 'GET', path);
    check(`student ${path}`, r.status === 200, r.status);
  }
  r = await req(stu, 'GET', '/exams');
  check('student sees own grade', r.text.includes('17.5'), 'grade missing');
  r = await req(stu, 'GET', '/progress');
  check('student progress shows grade', r.text.includes('17.5'), 'grade missing');
  r = await req(stu, 'GET', '/qureo');
  check('qureo tab links to portal (no iframe)', r.text.includes('me-portal.qureo.education/login') && r.text.includes('افتح منصة QUREO') && !r.text.includes('<iframe'), 'bad qureo tab');
  r = await req(stu, 'GET', '/admin');
  check('student blocked from admin', r.status === 403, r.status);
  r = await req(stu, 'GET', '/admin/students');
  check('student blocked from student list', r.status === 403, r.status);

  /* ------- عزل البيانات ------- */
  if (second) {
    const stu2 = jar();
    r = await req(stu2, 'POST', '/login', { code: second[0], password: second[2] });
    check('second student login', r.status === 302, r.status);
    r = await req(stu2, 'GET', '/exams');
    check('other student cannot see first student grade', !r.text.includes('17.5'), 'leak');
  }

  /* ------- خروج ------- */
  r = await req(stu, 'GET', '/progress');
  const lcsrf = csrfFrom(r.text);
  r = await req(stu, 'POST', '/logout', { _csrf: lcsrf });
  check('logout', r.status === 302 && r.location === '/login', `${r.status} ${r.location}`);
  r = await req(stu, 'GET', '/');
  check('session gone after logout', r.status === 302, r.status);

  console.log(`\n${pass} ناجح، ${fail} فاشل`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('CRASH', err); process.exit(1); });
