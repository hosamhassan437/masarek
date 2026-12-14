'use strict';
const path = require('path');
const express = require('express');
const db = require('./src/db');
const auth = require('./src/auth');
const U = require('./src/util');
const D = require('./src/data');
const { seedIfEmpty } = require('./src/seed');

const app = express();
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

app.use(auth.attachUser);
// رسم ولون كل مادة (نفس هوية التصميم)
function subjectVisual(subject) {
  const s = String(subject || '');
  if (s.includes('برمج')) return { img: '/img/subj-ai.png', tone: 'blue', icon: 'code' };
  if (s.includes('مالي')) return { img: '/img/subj-finance.png', tone: 'teal', icon: 'chart' };
  if (s.includes('سيبران')) return { img: '/img/subj-cyber.png', tone: 'indigo', icon: 'key' };
  if (s.includes('بحث')) return { img: null, tone: 'amber', icon: 'flask' };
  return { img: null, tone: 'blue', icon: 'book' };
}

app.use((req, res, next) => {
  res.locals.U = U;
  res.locals.subjectVisual = subjectVisual;
  res.locals.teacher = {
    nameAr: process.env.TEACHER_NAME_AR || 'مستر حسام حسن',
    nameEn: process.env.TEACHER_NAME_EN || 'Mr. Hosam Hassan',
  };
  res.locals.languages = [
    { key: 'js', label: 'JavaScript' },
    { key: 'py', label: 'Python' },
    { key: 'html', label: 'HTML/CSS' },
    { key: 'sql', label: 'SQL' },
  ];
  res.locals.WEEKDAYS = D.WEEKDAYS;
  res.locals.currentPath = req.path;
  res.locals.ok = req.query.ok || '';
  res.locals.err = req.query.err || '';
  next();
});

// أي :id في المسار لازم يكون رقم، وإلا 404 بدل خطأ سيرفر
app.param('id', (req, res, next, id) => {
  if (!/^\d+$/.test(String(id))) return res.status(404).send('الصفحة مش موجودة.');
  return next();
});

const studentOnly = auth.requireRole('student');
const teacherOnly = auth.requireRole('teacher');

/* ============================ الصحة ============================ */

app.get('/healthz', async (req, res) => {
  try {
    await db.one('SELECT 1 AS ok');
    res.json({ ok: true, driver: db.driver() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ============================ الدخول ============================ */

app.get('/login', (req, res) => {
  if (req.user) return res.redirect(req.user.role === 'teacher' ? '/admin' : '/');
  res.render('login', { title: 'تسجيل الدخول', code: '' });
});

app.post('/login', async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const password = String(req.body.password || '');
    const key = `${req.ip}|${code}`;
    if (auth.tooManyAttempts(key)) {
      return res.status(429).render('login', { title: 'تسجيل الدخول', code, error: 'محاولات دخول كتير. استنى 10 دقايق وجرّب تاني.' });
    }
    const user = await db.one('SELECT * FROM users WHERE upper(code) = $1 AND active', [code]);
    if (!user || !auth.verifyPassword(password, user.password_hash)) {
      auth.noteFailure(key);
      return res.status(401).render('login', { title: 'تسجيل الدخول', code, error: 'الكود أو كلمة السر غلط.' });
    }
    auth.clearFailures(key);
    const token = await auth.createSession(user.id);
    res.setHeader('Set-Cookie', `${auth.COOKIE}=${token}; ${auth.cookieOptions()}`);
    res.redirect(user.role === 'teacher' ? '/admin' : '/');
  } catch (err) { next(err); }
});

app.post('/logout', auth.checkCsrf, async (req, res, next) => {
  try {
    await auth.destroySession(req.sid);
    res.setHeader('Set-Cookie', `${auth.COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.redirect('/login');
  } catch (err) { next(err); }
});

app.get('/password', (req, res) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'teacher') return res.redirect('/');
  res.render('password', { title: 'تغيير كلمة السر' });
});

app.post('/password', auth.checkCsrf, async (req, res, next) => {
  try {
    if (!req.user) return res.redirect('/login');
    if (req.user.role !== 'teacher') return res.redirect('/');
    const current = String(req.body.current || '');
    const next1 = String(req.body.password || '');
    const next2 = String(req.body.password2 || '');
    const user = await db.one('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const fail = (msg) => res.status(400).render('password', { title: 'تغيير كلمة السر', error: msg });
    if (!user || !auth.verifyPassword(current, user.password_hash)) return fail('كلمة السر الحالية غلط.');
    if (next1.length < 6) return fail('كلمة السر الجديدة لازم تكون 6 حروف أو أرقام على الأقل.');
    if (next1 !== next2) return fail('كلمة السر الجديدة والتأكيد مش زي بعض.');
    await db.query(
      'UPDATE users SET password_hash = $2, must_change_password = FALSE, initial_password = NULL WHERE id = $1',
      [user.id, auth.hashPassword(next1)]
    );
    res.redirect(user.role === 'teacher' ? '/admin?ok=' + encodeURIComponent('اتغيرت كلمة السر.') : '/?ok=' + encodeURIComponent('اتغيرت كلمة السر.'));
  } catch (err) { next(err); }
});

app.get('/', async (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role === 'teacher') return res.redirect('/admin');
  try {
    const classId = req.user.class_id;
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    const upcoming = await db.all(
      `SELECT * FROM events WHERE event_date >= $2 AND (class_id IS NULL OR class_id = $1)
        ORDER BY event_date ASC LIMIT 3`,
      [classId, U.todayIso()]
    );
    const exams = await db.all(
      `SELECT * FROM exams WHERE class_id = $1 ORDER BY (exam_date IS NULL), exam_date ASC`, [classId]
    );
    const grades = await db.all(
      `SELECT g.score, e.max_score, e.title, e.exam_date FROM grades g JOIN exams e ON e.id = g.exam_id
        WHERE g.student_id = $1 AND g.score IS NOT NULL ORDER BY e.exam_date DESC NULLS LAST`, [req.user.id]
    );
    const courses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [classId]);
    const nextExam = exams.find((e) => e.exam_date && U.isoDay(e.exam_date) >= U.todayIso()) || exams.find((e) => !e.exam_date) || null;
    res.render('student/home', {
      title: 'الرئيسية', qureo, upcoming, exams, grades, courses, nextExam,
      avg: grades.length ? grades.reduce((s, g) => s + Number(g.score), 0) / grades.length : null,
    });
  } catch (err) { next(err); }
});

app.get('/curriculum', studentOnly, async (req, res, next) => {
  try {
    const courses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [req.user.class_id]);
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    res.render('student/curriculum', { title: 'المنهج', courses, qureo });
  } catch (err) { next(err); }
});

app.get('/dates', studentOnly, async (req, res, next) => {
  try {
    const events = await db.all(
      `SELECT * FROM events WHERE (class_id IS NULL OR class_id = $1) ORDER BY event_date ASC`, [req.user.class_id]
    );
    const lessons = await db.all('SELECT * FROM timetable ORDER BY weekday, sort');
    res.render('student/dates', { title: 'المواعيد', events, lessons });
  } catch (err) { next(err); }
});

app.get('/exams', studentOnly, async (req, res, next) => {
  try {
    const exams = await db.all(
      `SELECT e.*, g.score FROM exams e
         LEFT JOIN grades g ON g.exam_id = e.id AND g.student_id = $2
        WHERE e.class_id = $1 ORDER BY (e.exam_date IS NULL), e.exam_date ASC`,
      [req.user.class_id, req.user.id]
    );
    res.render('student/exams', { title: 'الامتحانات', exams });
  } catch (err) { next(err); }
});

app.get('/qureo', studentOnly, async (req, res, next) => {
  try {
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    res.render('student/qureo', { title: 'QUREO', qureo });
  } catch (err) { next(err); }
});

app.get('/progress', studentOnly, async (req, res, next) => {
  try {
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    const courses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [req.user.class_id]);
    const grades = await db.all(
      `SELECT g.score, e.max_score, e.title, e.exam_date FROM grades g JOIN exams e ON e.id = g.exam_id
        WHERE g.student_id = $1 AND g.score IS NOT NULL ORDER BY e.exam_date DESC NULLS LAST`, [req.user.id]
    );
    res.render('student/progress', { title: 'التقدم', qureo, courses, grades });
  } catch (err) { next(err); }
});

/* ============================ لوحة المعلم ============================ */

app.get('/admin', teacherOnly, async (req, res, next) => {
  try {
    const stats = await db.one(
      `SELECT (SELECT count(*)::int FROM users WHERE role = 'student' AND active) AS students,
              (SELECT count(*)::int FROM classes) AS classes,
              (SELECT count(*)::int FROM qureo_progress WHERE certificate_on IS NOT NULL) AS certificates,
              (SELECT count(*)::int FROM grades WHERE score IS NOT NULL) AS grades`
    );
    const upcoming = await db.all(
      `SELECT e.*, c.name AS class_name FROM events e LEFT JOIN classes c ON c.id = e.class_id
        WHERE e.event_date >= $1 ORDER BY e.event_date ASC LIMIT 5`, [U.todayIso()]
    );
    const pending = await db.all(
      `SELECT e.*, c.name AS class_name,
              (SELECT count(*)::int FROM grades g WHERE g.exam_id = e.id AND g.score IS NOT NULL) AS graded,
              (SELECT count(*)::int FROM users u WHERE u.class_id = e.class_id AND u.role = 'student' AND u.active) AS total
         FROM exams e JOIN classes c ON c.id = e.class_id
        ORDER BY (e.exam_date IS NULL), e.exam_date DESC LIMIT 6`
    );
    const classes = await db.all(
      `SELECT c.*, (SELECT count(*)::int FROM users u WHERE u.class_id = c.id AND u.role='student') AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    res.render('admin/home', { title: 'لوحة المعلم', stats, upcoming, pending, classes });
  } catch (err) { next(err); }
});

app.get('/admin/students', teacherOnly, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const classId = Number(req.query.class || 0) || null;
    const params = [];
    const where = ["u.role = 'student'"];
    if (q) { params.push(`%${q}%`); where.push(`(u.name ILIKE $${params.length} OR u.code ILIKE $${params.length})`); }
    if (classId) { params.push(classId); where.push(`u.class_id = $${params.length}`); }
    const students = await db.all(
      `SELECT u.id, u.code, u.name, u.active, c.name AS class_name, qp.status AS qureo_status,
              qp.chapters_done, qp.chapters_total, qp.certificate_on,
              (SELECT round(avg(g.score)::numeric, 1) FROM grades g WHERE g.student_id = u.id AND g.score IS NOT NULL) AS avg_score
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
         LEFT JOIN qureo_progress qp ON qp.student_id = u.id
        WHERE ${where.join(' AND ')} ORDER BY c.sort NULLS LAST, u.code`,
      params
    );
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    res.render('admin/students', { title: 'الطلاب', students, classes, q, classId });
  } catch (err) { next(err); }
});

app.post('/admin/students', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const code = String(req.body.code || '').trim().toUpperCase();
    const classId = Number(req.body.class_id) || null;
    if (!name || !code || !classId) {
      return res.redirect('/admin/students?err=' + encodeURIComponent('الاسم والكود والفصل مطلوبين.'));
    }
    const exists = await db.one('SELECT 1 AS x FROM users WHERE upper(code) = $1', [code]);
    if (exists) return res.redirect('/admin/students?err=' + encodeURIComponent('الكود ده مستخدم قبل كده.'));
    const password = auth.randomPassword(8);
    const row = await db.one(
      `INSERT INTO users (code, name, role, class_id, password_hash, initial_password, must_change_password)
       VALUES ($1,$2,'student',$3,$4,$5,TRUE) RETURNING id`,
      [code, name, classId, auth.hashPassword(password), password]
    );
    await db.query(
      `INSERT INTO qureo_progress (student_id, track, chapters_total, status) VALUES ($1,$2,42,'لم يبدأ')
       ON CONFLICT (student_id) DO NOTHING`, [row.id, D.QUREO.track]
    );
    res.redirect('/admin/students/' + row.id + '?ok=' + encodeURIComponent(`اتضاف الطالب. كلمة السر الأولية: ${password}`));
  } catch (err) { next(err); }
});

app.get('/admin/students/:id', teacherOnly, async (req, res, next) => {
  try {
    const student = await db.one(
      `SELECT u.*, c.name AS class_name FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.id = $1 AND u.role = 'student'`, [Number(req.params.id)]
    );
    if (!student) return res.status(404).send('الطالب مش موجود.');
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [student.id]);
    const grades = await db.all(
      `SELECT g.*, e.title, e.max_score, e.exam_date FROM grades g JOIN exams e ON e.id = g.exam_id
        WHERE g.student_id = $1 ORDER BY (e.exam_date IS NULL), e.exam_date DESC`, [student.id]
    );
    const exams = await db.all('SELECT * FROM exams WHERE class_id = $1 ORDER BY (exam_date IS NULL), exam_date', [student.class_id]);
    res.render('admin/student', { title: student.name, student, qureo, grades, exams });
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/qureo', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const done = U.num(req.body.chapters_done, 0);
    const total = U.num(req.body.chapters_total, 42) || 42;
    const status = String(req.body.status || 'جارٍ');
    const cert = req.body.certificate_on ? String(req.body.certificate_on) : null;
    await db.query(
      `INSERT INTO qureo_progress (student_id, track, chapters_done, chapters_total, certificate_on, status, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6, now())
       ON CONFLICT (student_id) DO UPDATE SET chapters_done = $3, chapters_total = $4,
         certificate_on = $5, status = $6, updated_at = now()`,
      [id, String(req.body.track || D.QUREO.track), done, total, cert, status]
    );
    res.redirect(`/admin/students/${id}?ok=` + encodeURIComponent('اتحدّث تقدّم QUREO.'));
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/password', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const password = auth.randomPassword(8);
    await db.query(
      'UPDATE users SET password_hash = $2, initial_password = $3, must_change_password = FALSE WHERE id = $1',
      [id, auth.hashPassword(password), password]
    );
    res.redirect(`/admin/students/${id}?ok=` + encodeURIComponent(`كلمة السر الجديدة: ${password} — اعرضها للطالب مرة واحدة.`));
  } catch (err) { next(err); }
});

// المعلم بيحدد كلمة سر معينة لطالب واحد
app.post('/admin/students/:id/password-set', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const password = String(req.body.password || '').trim();
    if (password.length < 6) {
      return res.redirect(`/admin/students/${id}?err=` + encodeURIComponent('كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.'));
    }
    await db.query(
      'UPDATE users SET password_hash = $2, initial_password = $3, must_change_password = FALSE WHERE id = $1',
      [id, auth.hashPassword(password), password]
    );
    res.redirect(`/admin/students/${id}?ok=` + encodeURIComponent('اتغيّرت كلمة سر الطالب.'));
  } catch (err) { next(err); }
});

// المعلم بيحدد كلمة سر واحدة لكل الطلاب
app.post('/admin/students/password-all', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const password = String(req.body.password || '').trim();
    if (password.length < 6) {
      return res.redirect('/admin/accounts?err=' + encodeURIComponent('كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.'));
    }
    const rows = await db.query("SELECT id FROM users WHERE role = 'student'");
    for (const row of rows.rows || rows) {
      await db.query(
        'UPDATE users SET password_hash = $2, initial_password = $3, must_change_password = FALSE WHERE id = $1',
        [row.id, auth.hashPassword(password), password]
      );
    }
    res.redirect('/admin/accounts?ok=' + encodeURIComponent(`اتغيّرت كلمة السر لكل الطلاب (${(rows.rows || rows).length}).`));
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/toggle', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await db.query('UPDATE users SET active = NOT active WHERE id = $1', [id]);
    res.redirect(`/admin/students/${id}?ok=` + encodeURIComponent('اتغيّرت حالة الحساب.'));
  } catch (err) { next(err); }
});

app.get('/admin/exams', teacherOnly, async (req, res, next) => {
  try {
    const exams = await db.all(
      `SELECT e.*, c.name AS class_name,
              (SELECT count(*)::int FROM grades g WHERE g.exam_id = e.id AND g.score IS NOT NULL) AS graded,
              (SELECT count(*)::int FROM users u WHERE u.class_id = e.class_id AND u.role = 'student' AND u.active) AS total
         FROM exams e JOIN classes c ON c.id = e.class_id
        ORDER BY (e.exam_date IS NULL), e.exam_date DESC`, []
    );
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    res.render('admin/exams', { title: 'الامتحانات', exams, classes });
  } catch (err) { next(err); }
});

app.post('/admin/exams', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id);
    const title = String(req.body.title || '').trim();
    if (!classId || !title) return res.redirect('/admin/exams?err=' + encodeURIComponent('عنوان الامتحان والفصل مطلوبين.'));
    await db.query(
      `INSERT INTO exams (class_id, title, subject, details, exam_date, starts_at, duration_min, status, max_score)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        classId, title,
        String(req.body.subject || ''),
        String(req.body.details || ''),
        req.body.exam_date || null,
        req.body.starts_at || null,
        req.body.duration_min ? U.num(req.body.duration_min, 0) : null,
        String(req.body.status || 'لم يُحدد'),
        U.num(req.body.max_score, 10) || 10,
      ]
    );
    res.redirect('/admin/exams?ok=' + encodeURIComponent('اتضاف الامتحان.'));
  } catch (err) { next(err); }
});

app.post('/admin/exams/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('DELETE FROM exams WHERE id = $1', [Number(req.params.id)]);
    res.redirect('/admin/exams?ok=' + encodeURIComponent('اتمسح الامتحان ودرجاته.'));
  } catch (err) { next(err); }
});

app.get('/admin/exams/:id/grades', teacherOnly, async (req, res, next) => {
  try {
    const exam = await db.one(
      `SELECT e.*, c.name AS class_name FROM exams e JOIN classes c ON c.id = e.class_id WHERE e.id = $1`,
      [Number(req.params.id)]
    );
    if (!exam) return res.status(404).send('الامتحان مش موجود.');
    const rows = await db.all(
      `SELECT u.id, u.code, u.name, g.score, g.note
         FROM users u LEFT JOIN grades g ON g.student_id = u.id AND g.exam_id = $2
        WHERE u.class_id = $1 AND u.role = 'student' AND u.active
        ORDER BY u.code`, [exam.class_id, exam.id]
    );
    res.render('admin/exam-grades', { title: 'رصد الدرجات', exam, rows });
  } catch (err) { next(err); }
});

app.post('/admin/exams/:id/grades', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const examId = Number(req.params.id);
    const exam = await db.one('SELECT * FROM exams WHERE id = $1', [examId]);
    if (!exam) return res.status(404).send('الامتحان مش موجود.');
    const body = req.body || {};
    for (const key of Object.keys(body)) {
      const match = /^score_(\d+)$/.exec(key);
      if (!match) continue;
      const sid = Number(match[1]);
      const value = String(body[key]).trim();
      if (!sid) continue;
      if (value === '') {
        await db.query('DELETE FROM grades WHERE exam_id = $1 AND student_id = $2', [examId, sid]);
        continue;
      }
      const score = Math.max(0, Math.min(U.num(exam.max_score, 10), U.num(value, 0)));
      await db.query(
        `INSERT INTO grades (exam_id, student_id, score, note, updated_at) VALUES ($1,$2,$3,$4, now())
         ON CONFLICT (exam_id, student_id) DO UPDATE SET score = $3, note = $4, updated_at = now()`,
        [examId, sid, score, String(body[`note_${sid}`] || '')]
      );
    }
    res.redirect(`/admin/exams/${examId}/grades?ok=` + encodeURIComponent('اتحفظت الدرجات.'));
  } catch (err) { next(err); }
});

app.get('/admin/dates', teacherOnly, async (req, res, next) => {
  try {
    const events = await db.all(
      `SELECT e.*, c.name AS class_name FROM events e LEFT JOIN classes c ON c.id = e.class_id ORDER BY e.event_date ASC`
    );
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const lessons = await db.all('SELECT * FROM timetable ORDER BY weekday, sort');
    res.render('admin/dates', { title: 'المواعيد', events, classes, lessons });
  } catch (err) { next(err); }
});

app.post('/admin/dates', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const date = req.body.event_date;
    if (!title || !date) return res.redirect('/admin/dates?err=' + encodeURIComponent('العنوان والتاريخ مطلوبين.'));
    await db.query(
      'INSERT INTO events (title, kind, event_date, class_id, note) VALUES ($1,$2,$3,$4,$5)',
      [title, String(req.body.kind || 'جلسة'), date, Number(req.body.class_id) || null, String(req.body.note || '')]
    );
    res.redirect('/admin/dates?ok=' + encodeURIComponent('اتضاف الموعد.'));
  } catch (err) { next(err); }
});

app.post('/admin/dates/:id/done', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('UPDATE events SET done = NOT done WHERE id = $1', [Number(req.params.id)]);
    res.redirect('/admin/dates?ok=' + encodeURIComponent('اتغيّرت حالة الموعد.'));
  } catch (err) { next(err); }
});

app.post('/admin/dates/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('DELETE FROM events WHERE id = $1', [Number(req.params.id)]);
    res.redirect('/admin/dates?ok=' + encodeURIComponent('اتمسح الموعد.'));
  } catch (err) { next(err); }
});

app.get('/admin/courses', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all(
      `SELECT c.*, (SELECT count(*)::int FROM users u WHERE u.class_id = c.id AND u.role='student') AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    const courses = await db.all('SELECT * FROM courses ORDER BY class_id, sort, id');
    res.render('admin/courses', { title: 'المنهج', classes, courses });
  } catch (err) { next(err); }
});

app.post('/admin/courses', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id);
    const subject = String(req.body.subject || '').trim();
    if (!classId || !subject) return res.redirect('/admin/courses?err=' + encodeURIComponent('اسم المادة والفصل مطلوبين.'));
    await db.query(
      'INSERT INTO courses (class_id, subject, source, size, status, sort) VALUES ($1,$2,$3,$4,$5, 99)',
      [classId, subject, String(req.body.source || ''), String(req.body.size || ''), String(req.body.status || 'جارٍ')]
    );
    res.redirect('/admin/courses?ok=' + encodeURIComponent('اتضافت المادة.'));
  } catch (err) { next(err); }
});

app.post('/admin/courses/:id/status', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('UPDATE courses SET status = $2 WHERE id = $1', [Number(req.params.id), String(req.body.status || 'جارٍ')]);
    res.redirect('/admin/courses?ok=' + encodeURIComponent('اتغيّرت حالة المادة.'));
  } catch (err) { next(err); }
});

app.post('/admin/courses/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('DELETE FROM courses WHERE id = $1', [Number(req.params.id)]);
    res.redirect('/admin/courses?ok=' + encodeURIComponent('اتمسحت المادة.'));
  } catch (err) { next(err); }
});

app.get('/admin/accounts', teacherOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT u.id, u.code, u.name, u.active, u.initial_password, u.must_change_password, c.name AS class_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.role = 'student' ORDER BY c.sort NULLS LAST, u.code`
    );
    res.render('admin/accounts', { title: 'كشف الحسابات', rows });
  } catch (err) { next(err); }
});

app.get('/admin/accounts.csv', teacherOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT u.code, u.name, c.name AS class_name, u.initial_password
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.role = 'student' ORDER BY c.sort NULLS LAST, u.code`
    );
    const csv = U.toCsv([['الكود', 'الاسم', 'الفصل', 'كلمة السر الأولية'], ...rows.map((r) => [r.code, r.name, r.class_name, r.initial_password || ''])]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="masarek-accounts.csv"');
    res.send(csv);
  } catch (err) { next(err); }
});

/* ============================ 404 و الأخطاء ============================ */

app.use((req, res) => res.status(404).send('الصفحة مش موجودة.'));

app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(500).send('حصل خطأ في السيرفر. جرّب تحديث الصفحة.');
});

/* ============================ التشغيل ============================ */

async function prepareDatabase(attempts = 5) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await db.init();
      await seedIfEmpty();
      return;
    } catch (err) {
      const last = i === attempts;
      console.error(`[masarek] محاولة ${i}/${attempts} للاتصال بقاعدة البيانات فشلت: ${err.message}`);
      if (last) throw err;
      await new Promise((resolve) => setTimeout(resolve, 2000 * i));
    }
  }
}

async function start() {
  await prepareDatabase();
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, () => {
    console.log(`[masarek] شغال على المنفذ ${port} — قاعدة البيانات: ${db.driver()}`);
  });

  const shutdown = (signal) => {
    console.log(`[masarek] ${signal} — بغلق السيرفر`);
    server.close(async () => {
      try { await db.end(); } catch (err) { console.error(err.message); }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[masarek] فشل التشغيل:', err);
    process.exit(1);
  });
}

module.exports = app;
