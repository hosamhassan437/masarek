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
  check('blue theme applied', r.text.includes('data-theme="blue"'), r.text.slice(0, 120));

  r = await req(admin, 'GET', '/admin/students');
  check('students list has S1-01', r.text.includes('S1-01'));
  check('students list has S2-62', r.text.includes('S2-62'));

  r = await req(admin, 'GET', '/admin/accounts');
  const rows = r.text.split('<div class="row">').slice(1).map((block) => {
    const code = /<span class="code">([^<]+)</.exec(block);
    const pw = /<span class="pw">([^<]*)</.exec(block);
    const name = /<div class="row-name">([^<]+)/.exec(block);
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

  r = await req(admin, 'GET', '/admin/courses');
  check('courses page', r.status === 200 && r.text.includes('الثقافة المالية'), r.status);
  r = await req(admin, 'GET', '/admin/accounts.csv');
  check('csv export', r.status === 200 && r.text.includes('S1-01'));
  r = await req(admin, 'POST', '/admin/dates', { title: 'بدون توكن', event_date: '2027-04-10' });
  check('csrf blocks post', r.status === 403, r.status);

  /* ------- الطالب ------- */
  const stu = jar();
  r = await req(stu, 'POST', '/login', { code: studentCode, password: studentPw });
  check('student login', r.status === 302 && r.location === '/', `${r.status} ${r.location}`);
  r = await req(stu, 'GET', '/');
  check('student forced to change password', r.status === 302 && r.location === '/password', `${r.status} ${r.location}`);
  r = await req(stu, 'GET', '/password');
  const scsrf = csrfFrom(r.text);
  r = await req(stu, 'POST', '/password', { _csrf: scsrf, current: studentPw, password: 'abc12345', password2: 'abc12345' });
  check('password changed', r.status === 302, r.status);
  r = await req(stu, 'GET', '/');
  check('student home', r.status === 200 && r.text.includes('أهلًا'), r.status);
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
    r = await req(stu2, 'GET', '/password');
    const c2 = csrfFrom(r.text);
    await req(stu2, 'POST', '/password', { _csrf: c2, current: second[2], password: 'xyz98765', password2: 'xyz98765' });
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
