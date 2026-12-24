'use strict';
const path = require('path');
const express = require('express');
const db = require('./src/db');
const auth = require('./src/auth');
const U = require('./src/util');
const D = require('./src/data');
const names = require('./src/names');
const subjects = require('./src/subjects');
const qureoSync = require('./src/qureo-sync');
const secrets = require('./src/secrets');
const csv = require('./src/csv');
const certificate = require('./src/certificate');
const certificates = require('./src/certificates');
const certIssue = require('./src/cert-issue');
const assistant = require('./src/assistant');
const books = require('./src/books');
const bookIndex = require('./src/book-index');
const bookText = require('./src/book-text');
const accountsPdf = require('./src/accounts-pdf');
const backup = require('./src/backup');
const lessons = require('./src/lessons');
const analytics = require('./src/analytics');
const notify = require('./src/notify');
const projects = require('./src/projects');
const research = require('./src/research');
const studentAdmin = require('./src/students');
const storage = require('./src/storage');

// كاش كشوف الحسابات PDF: التوليد تقيل (SVG→PNG→PDF)، فالملف بيتحفظ في الذاكرة
// وبيترجع فورًا لو البيانات ما اتغيرتش.
const pdfCache = new Map();
function pdfCacheGet(key) {
  const hit = pdfCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > 20 * 60 * 1000) { pdfCache.delete(key); return null; }
  return hit.buf;
}
function pdfCacheSet(key, buf) {
  if (pdfCache.size > 12) pdfCache.delete(pdfCache.keys().next().value);
  pdfCache.set(key, { buf, at: Date.now() });
}

/** المسارات بتخص الصف الثاني بس */
function isTrackClass(cls) {
  const label = String((cls && (cls.name + ' ' + cls.grade)) || '');
  return /ثاني/.test(label) && !/أول/.test(label);
}
const { seedIfEmpty } = require('./src/seed');

const app = express();
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
// صفحات HTML عمرها ما تتخزن في كاش وسيط (Cloudflare/بروكسي/متصفح قديم): كل زيارة
// لازم تروح للسيرفر عشان الزائر الجديد يشوف النسخة الحالية، مش نسخة قديمة.
// الملفات الثابتة (css/js/صور/خطوط) بتسيبها express.static بكاش ساعة زي ما هي.
app.use((req, res, next) => {
  if (req.method === 'GET' && !/\.(?:css|js|mjs|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|map|xml|txt|pdf)$/i.test(req.path)) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

app.use(auth.attachUser);
// إحصائيات الاستخدام: بيتسجل في الخلفية على دفعات، من غير ما يبطّأ أي صفحة
app.use(analytics.trackPageView);
// نسخة احتياطية دورية: أول زيارة بعد 20 ساعة من آخر نسخة ناجحة بتشغّل واحدة في الخلفية
app.use((req, res, next) => { backup.maybeAutoRun(); next(); });
// رسم ولون كل مادة (نفس هوية التصميم)
function subjectVisual(subject) {
  const s = String(subject || '');
  if (s.includes('برمج')) return { img: '/img/subj-ai.png', tone: 'blue', icon: 'code' };
  if (s.includes('مالي')) return { img: '/img/subj-finance.png', tone: 'teal', icon: 'chart' };
  if (s.includes('سيبران')) return { img: '/img/subj-cyber.png', tone: 'indigo', icon: 'key' };
  if (s.includes('بحث')) return { img: null, tone: 'amber', icon: 'flask' };
  return { img: null, tone: 'blue', icon: 'book' };
}

// كاش بسيط: هل الفصل بتاعه فيه مادة الثقافة المالية؟ (بيتغير نادرًا)
const financeClassCache = new Map();
async function isFinanceClass(classId) {
  if (!classId) return false;
  if (financeClassCache.has(classId)) return financeClassCache.get(classId);
  let value = false;
  try {
    value = (await certIssue.subjectKeyForClass(classId)) === 'finance';
  } catch (err) {
    return false;
  }
  financeClassCache.set(classId, value);
  return value;
}

// عدّاد الإشعارات غير المقروءة (للطلبة بس) — استعلام واحد على فهرس
app.use((req, res, next) => {
  res.locals.unread = 0;
  if (!req.user || req.user.role !== 'student') return next();
  notify.unreadCount(req.user.id)
    .then((n) => { res.locals.unread = n; next(); })
    .catch(() => next());
});

app.use((req, res, next) => {
  res.locals.U = U;
  res.locals.subjectVisual = subjectVisual;
  res.locals.teacher = {
    nameAr: process.env.TEACHER_NAME_AR || 'Mr. Hosam Hassan Abdelhafeez',
    nameEn: process.env.TEACHER_NAME_EN || '',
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
  res.locals.assistantReady = assistant.ready();
  // رابط منصة الثقافة المالية (بيتظبط من متغير بيئة، من غير أي تغيير في الكود)
  res.locals.finlitUrl = String(process.env.FINLIT_URL || '').trim();
  res.locals.isFinanceClass = false;
  if (req.user && req.user.role === 'student' && req.user.class_id) {
    return isFinanceClass(req.user.class_id)
      .then((ok) => { res.locals.isFinanceClass = ok; next(); })
      .catch(() => next());
  }
  next();
});

// أي :id في المسار لازم يكون رقم، وإلا 404 بدل خطأ سيرفر
app.param('id', (req, res, next, id) => {
  if (!/^\d+$/.test(String(id))) return res.status(404).send('الصفحة مش موجودة.');
  return next();
});

const studentOnly = auth.requireRole('student');
const teacherOnly = auth.requireRole('teacher');
const signedIn = (req, res, next) => (req.user ? next() : res.redirect('/login'));

/* ============================ الصحة ============================ */

/* ============================ الظهور في جوجل ============================ */

// robots.txt: الصفحات العامة بس مسموحة، وكل حاجة ورا تسجيل الدخول ممنوعة
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: *',
    'Allow: /$',
    'Allow: /login',
    'Disallow: /admin',
    'Disallow: /books',
    'Disallow: /certificate',
    'Disallow: /progress',
    'Disallow: /exams',
    'Disallow: /dates',
    'Disallow: /curriculum',
    'Disallow: /qureo',
    'Disallow: /assistant',
    'Disallow: /api/',
    'Disallow: /password',
    '',
    'Sitemap: ' + (process.env.PUBLIC_BASE_URL || 'https://masarek.onrender.com') + '/sitemap.xml',
    '',
  ].join('\n'));
});

// sitemap.xml: الصفحات العامة اللي مسموح لجوجل يفهرسها
app.get('/sitemap.xml', (req, res) => {
  const base = String(process.env.PUBLIC_BASE_URL || 'https://masarek.onrender.com').replace(/\/+$/, '');
  const urls = [base + '/', base + '/login'];
  const today = new Date().toISOString().slice(0, 10);
  res.type('application/xml').send(
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${u}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>${u.endsWith('/login') ? '0.6' : '1.0'}</priority></url>`).join('\n') +
    '\n</urlset>\n'
  );
});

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
    const user = await db.one('SELECT * FROM users WHERE upper(code) = $1 AND active AND deleted_at IS NULL', [code]);
    if (!user || !auth.verifyPassword(password, user.password_hash)) {
      auth.noteFailure(key);
      return res.status(401).render('login', { title: 'تسجيل الدخول', code, error: 'الكود أو كلمة السر غلط.' });
    }
    auth.clearFailures(key);
    analytics.record('login', { userId: user.id, path: '/login', status: 200 });
    const token = await auth.createSession(user.id);
    res.setHeader('Set-Cookie', `${auth.COOKIE}=${token}; ${auth.cookieOptions()}`);
    res.redirect(user.role === 'teacher' ? '/admin' : '/');
  } catch (err) { next(err); }
});

// الخروج لازم ينجح دايمًا: من غير CSRF، وبيمسح الكوكي حتى لو الجلسة مش موجودة
async function doLogout(req, res) {
  try {
    if (req.sid) await auth.destroySession(req.sid);
  } catch (err) {
    console.error('[logout] destroy failed:', err.message);
  }
  res.setHeader('Set-Cookie', `${auth.COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(303, '/login');
}
app.post('/logout', doLogout);
app.get('/logout', doLogout);

app.get('/password', (req, res) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'teacher') return res.redirect('/');
  res.render('password', { title: 'تغيير كلمة السر' });
});

// «حسابي» — بيانات الطالب نفسه (بند الشريط السفلي)
app.get('/me', signedIn, async (req, res, next) => {
  try {
    if (req.user.role === 'teacher') return res.redirect('/password');
    const cls = req.user.class_id ? await db.one('SELECT * FROM classes WHERE id = $1', [req.user.class_id]) : null;
    let grp = null;
    if (req.user.group_id) {
      try { grp = await db.one('SELECT * FROM public.project_groups WHERE id = $1', [req.user.group_id]); } catch (e) { grp = null; }
    }
    res.render('me', { title: 'حسابي', cls, grp });
  } catch (err) { next(err); }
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
  // الصفحة الرئيسية للزائر: صفحة تعريفية عامة (200 مش 302) فيها اللوجو والمميزات
  // وشرح بسيط، وزرار «دخول الطلبة» يودّي على /login. ميتا تحقق Google Search
  // Console بتفضل في الهيد لكل الصفحات، والميتا الوصفية بتتبعت للصفحة دي بس.
  if (!req.user) {
    const base = String(process.env.PUBLIC_BASE_URL || 'https://masarek.onrender.com').replace(/\/+$/, '');
    return res.render('landing', {
      title: 'منصة طلاب الثانوي',
      metaDescription: 'مسارك — منصة طلاب الثانوي: الدروس، كتب المنهج، الامتحانات والتصحيح التلقائي، متابعة التقدم، ومساعد الدراسة «فكر» اللي بيجاوب من كتبك. الكود وكلمة السر من المستر.',
      ogImage: base + '/img/landing/og.png',
      canonical: base + '/',
    });
  }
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
    const enabled = await subjects.enabledForClass(classId);
    const allCourses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [classId]);
    const courses = subjects.filterCourses(allCourses, enabled);
    const cards = await subjects.progressCards(req.user.id, classId);
    const nextExam = exams.find((e) => e.exam_date && U.isoDay(e.exam_date) >= U.todayIso()) || exams.find((e) => !e.exam_date) || null;
    const cert = await certificates.metaForStudent(req.user.id);
    const certSubject = await certIssue.subjectNameForClass(classId);
    const myTrack = await db.one(
      `SELECT t.name FROM public.tracks t JOIN users u ON u.track_id = t.id WHERE u.id = $1`, [req.user.id]
    ).catch(() => null);
    const liveSession = await currentSessionFor(req.user.class_id);
    res.render('student/home', {
      title: 'الرئيسية', qureo, upcoming, exams, grades, courses, nextExam, cards, cert, certSubject, liveSession,
      myTrack: myTrack ? myTrack.name : '',
      qureoOn: subjects.isEnabled(enabled, 'qureo'),
      avg: grades.length ? grades.reduce((s, g) => s + Number(g.score), 0) / grades.length : null,
    });
  } catch (err) { next(err); }
});

app.get('/curriculum', studentOnly, async (req, res, next) => {
  try {
    const enabled = await subjects.enabledForClass(req.user.class_id);
    const allCourses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [req.user.class_id]);
    const courses = subjects.filterCourses(allCourses, enabled);
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    const cards = await subjects.progressCards(req.user.id, req.user.class_id);
    res.render('student/curriculum', { title: 'المنهج', courses, qureo, cards, qureoOn: subjects.isEnabled(enabled, 'qureo') });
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
    const enabled = await subjects.enabledForClass(req.user.class_id);
    if (!subjects.isEnabled(enabled, 'qureo')) return res.status(404).send('المادة دي مش مفعّلة لفصلك.');
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    res.render('student/qureo', { title: 'QUREO', qureo });
  } catch (err) { next(err); }
});

app.get('/certificate', studentOnly, async (req, res, next) => {
  try {
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    const cert = await certificates.metaForStudent(req.user.id);
    const certTitle = await certIssue.titleForClass(req.user.class_id);
    res.render('student/certificate', { title: 'شهادتي', qureo, cert, certTitle });
  } catch (err) { next(err); }
});

/** الشهادة المحفوظة كصورة — بتتعرض جوه الصفحة (inline). */
app.get('/certificate/image', studentOnly, async (req, res, next) => {
  try {
    const file = await certificates.fileForStudent(req.user.id);
    if (!file) return res.status(404).send('مفيش صورة شهادة محفوظة لحسابك.');
    res.setHeader('Content-Type', file.mime_type || 'image/png');
    res.setHeader('Content-Length', String(file.image_data.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(file.image_data);
  } catch (err) { next(err); }
});

/**
 * تحميل الشهادة كملف على الجهاز.
 * لو فيه صورة شهادة محفوظة للطالب بنزّلها هي (تصميم الشهادة المعتمد).
 * لو مفيش، بنولّد PDF من بيانات التقدّم المحفوظة عندنا.
 * في الحالتين: الملف من دومين المنصة، مفيش أي تسجيل دخول على QUREO.
 */
app.get('/certificate/download', studentOnly, async (req, res, next) => {
  try {
    const code = String(req.user.code || 'student').replace(/[^A-Za-z0-9_-]/g, '');
    const file = await certificates.fileForStudent(req.user.id);
    if (file) {
      const ext = file.mime_type === 'application/pdf' ? 'pdf' : (file.mime_type === 'image/jpeg' ? 'jpg' : 'png');
      const safeName = String(req.user.name || code).replace(/[\\/:*?"<>|]+/g, ' ').trim() || code;
      const ascii = 'masarak-certificate-' + code + '.' + ext;
      const arabic = safeName + '.' + ext;
      res.setHeader('Content-Type', file.mime_type || 'image/png');
      res.setHeader('Content-Disposition', 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(arabic));
      res.setHeader('Content-Length', String(file.image_data.length));
      res.setHeader('Cache-Control', 'no-store');
      return res.end(file.image_data);
    }
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    if (!qureo || !qureo.certificate_on) return res.status(404).send('لسه مفيش شهادة صادرة لحسابك.');
    const pdf = await certificate.buildCertificate({
      name: req.user.name,
      code: req.user.code,
      done: qureo.chapters_done,
      total: qureo.chapters_total,
      dateText: U.fmtDate(qureo.certificate_on),
      site: (req.get('host') || 'masarek.onrender.com').replace(/^www\./, ''),
    });
    const asciiName = 'masarak-certificate-' + code + '.pdf';
    const arabicName = 'شهادة-مسارك-' + code + '.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(arabicName));
    res.setHeader('Content-Length', String(pdf.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(pdf);
  } catch (err) { next(err); }
});

/** نسخة PDF دايماً (بتتولّد من بيانات التقدّم) — مسار احتياطي. */
app.get('/certificate.pdf', studentOnly, async (req, res, next) => {
  try {
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    if (!qureo || !qureo.certificate_on) return res.status(404).send('لسه مفيش شهادة صادرة لحسابك.');
    const pdf = await certificate.buildCertificate({
      name: req.user.name,
      code: req.user.code,
      done: qureo.chapters_done,
      total: qureo.chapters_total,
      dateText: U.fmtDate(qureo.certificate_on),
      site: (req.get('host') || 'masarek.onrender.com').replace(/^www\./, ''),
    });
    const asciiName = 'masarak-certificate-' + String(req.user.code || 'student').replace(/[^A-Za-z0-9_-]/g, '') + '.pdf';
    const arabicName = 'شهادة-مسارك-' + String(req.user.code || '') + '.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(arabicName));
    res.setHeader('Content-Length', String(pdf.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(pdf);
  } catch (err) { next(err); }
});

/* ============================ الكتب ============================ */

// صفحة كتب الطالب: كتب فصله بس
app.get('/books', studentOnly, async (req, res, next) => {
  try {
    const rows = await books.listForClass(req.user.class_id);
    res.render('student/books', { title: 'الكتب', rows });
  } catch (err) { next(err); }
});

// تحميل/فتح الكتاب — بيتأكد إن الكتاب تبع فصل الطالب
app.get('/books/:id/file', signedIn, async (req, res, next) => {
  try {
    const wantId = Number(req.params.id);
    const row = req.user.role === 'teacher'
      ? await db.one('SELECT id, title, filename, mime_type, byte_size, data FROM books WHERE id = $1', [wantId])
      : await books.fileForStudent(wantId, req.user.class_id);
    if (!row) return res.status(404).send('الكتاب مش موجود.');
    const safe = String(row.filename || 'book.pdf').replace(/["\\\r\n]/g, '');
    res.setHeader('Content-Type', row.mime_type || 'application/pdf');
    res.setHeader('Content-Length', row.data.length);
    res.setHeader('Content-Disposition', `inline; filename="book-${row.id}.pdf"; filename*=UTF-8''${encodeURIComponent(safe)}`);
    res.setHeader('Cache-Control', 'private, max-age=600');
    return res.end(row.data);
  } catch (err) { next(err); }
});

// صفحة كتاب مفتوحة على رقم صفحة معيّن (فكر بيستخدمها كمصدر للرد)
app.get('/books/:id/page/:n', signedIn, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const page = Math.max(1, Math.min(3000, Number(req.params.n) || 1));
    const row = await db.one('SELECT id, title, class_id, filename FROM books WHERE id = $1', [id]);
    if (!row) return res.status(404).send('الكتاب مش موجود.');
    if (req.user.role !== 'teacher' && row.class_id !== req.user.class_id) return res.status(403).send('الكتاب مش تبع فصلك.');
    let text = '';
    try {
      const pg = await db.one('SELECT content FROM public.book_pages WHERE book_id = $1 AND page_no = $2', [id, page]);
      text = (pg && pg.content) || '';
    } catch (e) { /* الصفحة ممكن تكون مش مفهرسة */ }
    res.setHeader('Cache-Control', 'no-store');
    let hasImage = false;
    try {
      const im = await db.one('SELECT 1 AS ok FROM public.book_page_images WHERE book_id = $1 AND page_no = $2', [id, page]);
      hasImage = !!(im && im.ok);
    } catch (e) { /* الجدول ممكن يكون لسه مش موجود */ }
    res.render('student/book-page', { title: row.title, book: row, page, text: bookText.displayText(text), hasImage });
  } catch (err) { next(err); }
});

// صورة صفحة الكتاب — مترندرة مسبقًا (مش بتترندر جوه السيرفر عشان الذاكرة)
app.get('/books/:id/page/:n/image', signedIn, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const page = Math.max(1, Math.min(3000, Number(req.params.n) || 1));
    const row = await db.one('SELECT id, class_id FROM books WHERE id = $1', [id]);
    if (!row) return res.status(404).send('الكتاب مش موجود.');
    if (req.user.role !== 'teacher' && row.class_id !== req.user.class_id) return res.status(403).send('الكتاب مش تبع فصلك.');
    const img = await db.one('SELECT mime, bytes FROM public.book_page_images WHERE book_id = $1 AND page_no = $2', [id, page]);
    if (!img || !img.bytes) return res.status(404).send('صورة الصفحة مش متاحة.');
    res.setHeader('Content-Type', img.mime || 'image/jpeg');
    res.setHeader('Content-Length', img.bytes.length);
    res.setHeader('Cache-Control', 'private, max-age=2592000');
    return res.end(img.bytes);
  } catch (err) { next(err); }
});

// المعلم: إدارة الكتب
app.get('/admin/books', teacherOnly, async (req, res, next) => {
  try {
    const rows = await books.listAll();
    const classes = await db.all('SELECT id, name, grade FROM classes ORDER BY sort, id');
    res.render('admin/books', { title: 'الكتب', rows, classes, maxMb: Math.round(books.MAX_BYTES / (1024 * 1024)) });
  } catch (err) { next(err); }
});

// رفع/استبدال كتاب — الملف بييجي base64 في JSON عشان من غير مكتبات multipart
app.post('/admin/books', teacherOnly, express.json({ limit: '16mb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const body = req.body || {};
    const classId = Number(body.class_id) || 0;
    const title = String(body.title || '').trim();
    const filename = String(body.filename || 'book.pdf');
    const raw = String(body.data || '');
    const buffer = Buffer.from(raw, 'base64');
    try {
      const saved = await books.saveForClass({ classId, title, filename, buffer });
      // فهرسة أوتوماتيك للكتاب الجديد — مقفولة افتراضيًا لحد ما نتأكد إنها آمنة على نسخة 512MB
      if (saved && saved.id && process.env.BOOK_INDEX_ENABLED === '1') {
        bookIndex.indexBook(saved.id, { embeddings: false }).catch((e) => console.error('[books] index failed:', e.message));
      }
      await notify.notifyClass(classId || null, {
        kind: 'book', title: 'كتاب جديد: ' + title.slice(0, 100),
        body: 'مكتبة فصلك', link: '/books', dedupe: 'book:' + (saved && saved.id ? saved.id : title),
      });
    } catch (err) {
      return res.redirect('/admin/books?err=' + encodeURIComponent(err.message));
    }
    return res.redirect('/admin/books?ok=' + encodeURIComponent('اتحفظ الكتاب: ' + title));
  } catch (err) { next(err); }
});

// إعادة فهرسة كل الكتب (يدوي من لوحة المعلم)
let reindexing = false;
app.post('/admin/books/reindex', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    if (process.env.BOOK_INDEX_ENABLED !== '1') {
      return res.redirect('/admin/books?err=' + encodeURIComponent('الفهرسة متوقفة مؤقتًا لحد ما ننقلها لعملية منفصلة (كانت بتعمل restart للسيرفر).'));
    }
    if (reindexing) return res.redirect('/admin/books?ok=' + encodeURIComponent('الفهرسة شغالة بالفعل…'));
    reindexing = true;
    bookIndex.indexAll({ force: true, embeddings: false })
      .then((out) => console.log('[books] reindex done:', out.map((o) => `${o.bookId}:${o.chunks || 0}`).join(' ')))
      .catch((e) => console.error('[books] reindex failed:', e.message))
      .finally(() => { reindexing = false; });
    return res.redirect('/admin/books?ok=' + encodeURIComponent('بدأت الفهرسة في الخلفية — بتاخد دقيقة أو دقيقتين.'));
  } catch (err) { next(err); }
});

// حالة الفهرسة (للمعلم)
app.get('/admin/books/index-status', teacherOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT b.id, b.title,
              (SELECT count(*)::int FROM public.book_pages p WHERE p.book_id = b.id) AS pages,
              (SELECT count(*)::int FROM public.book_vectors v WHERE v.book_id = b.id) AS chunks,
              (SELECT count(*)::int FROM public.book_vectors v WHERE v.book_id = b.id AND v.dim > 0) AS vectors
         FROM books b ORDER BY b.id`
    );
    res.json({ reindexing, books: rows });
  } catch (err) { next(err); }
});

app.post('/admin/books/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await books.remove(Number(req.params.id));
    res.redirect('/admin/books?ok=' + encodeURIComponent('اتمسح الكتاب.'));
  } catch (err) { next(err); }
});

/* ============================ الدروس والفيديوهات ============================ */

const LESSON_SUBJECTS = ['البرمجة والذكاء الاصطناعي', 'الثقافة المالية', 'الأمن السيبراني', 'المشروعات البحثية'];

app.get('/lessons', studentOnly, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const rows = await lessons.listForClass(req.user.class_id, q);
    res.render('student/lessons', { title: 'الدروس', rows, q });
  } catch (err) { next(err); }
});

app.get('/lessons/:id/file', studentOnly, async (req, res, next) => {
  try {
    const row = await lessons.fileForStudent(Number(req.params.id), req.user.class_id);
    if (!row || !row.data) return res.status(404).send('الملف مش موجود.');
    const safe = String(row.file_name || 'lesson.pdf').replace(/["\\\r\n]/g, '');
    res.setHeader('Content-Type', row.mime_type || 'application/pdf');
    res.setHeader('Content-Length', row.data.length);
    res.setHeader('Content-Disposition', `inline; filename="lesson-${row.id}.pdf"; filename*=UTF-8''${encodeURIComponent(safe)}`);
    res.setHeader('Cache-Control', 'private, max-age=600');
    return res.end(row.data);
  } catch (err) { next(err); }
});

app.get('/admin/lessons', teacherOnly, async (req, res, next) => {
  try {
    const rows = await lessons.listAll();
    const classes = await db.all('SELECT id, name, grade FROM classes ORDER BY sort, id');
    res.render('admin/lessons', {
      title: 'الدروس', rows, classes, subjects: LESSON_SUBJECTS, maxMb: lessons.MAX_PDF_MB,
      edit: req.query.edit ? await lessons.get(Number(req.query.edit)) : null,
    });
  } catch (err) { next(err); }
});

// إضافة/تعديل درس — الفورم بيبعت JSON (والـPDF base64) عشان من غير مكتبات multipart
app.post('/admin/lessons', teacherOnly, express.json({ limit: '20mb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const body = req.body || {};
    const payload = {
      id: body.id ? Number(body.id) : null,
      title: body.title,
      class_id: body.class_id,
      subject: body.subject,
      unit: body.unit,
      kind: body.kind,
      url: body.url,
      description: body.description,
      sort: body.sort,
      published: body.published !== false,
    };
    if (body.kind === 'pdf' && body.data) {
      payload.buffer = Buffer.from(String(body.data), 'base64');
      payload.file_name = body.filename || 'lesson.pdf';
      payload.mime_type = body.mime_type || 'application/pdf';
    }
    const out = await lessons.save(payload);
    if (payload.published && !payload.id) {
      await notify.notifyClass(Number(payload.class_id) || null, {
        kind: 'lesson', title: 'درس جديد: ' + String(payload.title || '').slice(0, 100),
        body: String(payload.subject || '') + (payload.unit ? ' · ' + payload.unit : ''),
        link: '/lessons', dedupe: 'lesson:' + out.id,
      });
    }
    const msg = (payload.id ? 'اتحدّث الدرس: ' : 'اتنشر الدرس: ') + String(payload.title || '').slice(0, 60);
    if (req.xhr || String(req.headers.accept || '').includes('application/json')) {
      return res.json({ ok: true, id: out.id, message: msg });
    }
    return res.redirect('/admin/lessons?ok=' + encodeURIComponent(msg));
  } catch (err) {
    const msg = String(err.message || 'فشل حفظ الدرس.');
    if (req.xhr || String(req.headers.accept || '').includes('application/json')) {
      return res.status(400).json({ ok: false, error: msg });
    }
    return res.redirect('/admin/lessons?err=' + encodeURIComponent(msg));
  }
});

app.post('/admin/lessons/:id/toggle', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await lessons.togglePublished(Number(req.params.id));
    res.redirect('/admin/lessons?ok=' + encodeURIComponent('اتغيّرت حالة النشر.'));
  } catch (err) { next(err); }
});

app.post('/admin/lessons/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await lessons.remove(Number(req.params.id));
    res.redirect('/admin/lessons?ok=' + encodeURIComponent('اتمسح الدرس.'));
  } catch (err) { next(err); }
});

// تبويب الثقافة المالية: بيفتح منصة الثقافة المالية في تاب جديد
app.get('/finance', studentOnly, async (req, res, next) => {
  try {
    const url = String(process.env.FINLIT_URL || '').trim();
    res.setHeader('Cache-Control', 'no-store');
    if (url) return res.redirect(302, url);
    return res.render('student/finance', { title: 'الثقافة المالية', finlitUrl: '' });
  } catch (err) { next(err); }
});

app.get('/progress', studentOnly, async (req, res, next) => {
  try {
    const qureo = await db.one('SELECT * FROM qureo_progress WHERE student_id = $1', [req.user.id]);
    const enabled = await subjects.enabledForClass(req.user.class_id);
    const allCourses = await db.all('SELECT * FROM courses WHERE class_id = $1 ORDER BY sort, id', [req.user.class_id]);
    const courses = subjects.filterCourses(allCourses, enabled);
    const cards = await subjects.progressCards(req.user.id, req.user.class_id);
    const grades = await db.all(
      `SELECT g.score, e.max_score, e.title, e.exam_date FROM grades g JOIN exams e ON e.id = g.exam_id
        WHERE g.student_id = $1 AND g.score IS NOT NULL ORDER BY e.exam_date DESC NULLS LAST`, [req.user.id]
    );
    res.render('student/progress', { title: 'التقدم', qureo, courses, grades, cards });
  } catch (err) { next(err); }
});

/* ============================ مساعد «فكر» ============================ */

// آخر رسائل الطالب مع المساعد (عشان المحادثة تفضل ظاهرة لما يفتح الصفحة تاني)
app.get('/assistant/history', signedIn, async (req, res, next) => {
  try {
    const messages = await assistant.history(req.user.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ready: assistant.ready(), messages: messages.map((m) => ({ role: m.role, content: m.content })) });
  } catch (err) { next(err); }
});

// سؤال جديد للمساعد — المفتاح على السيرفر بس
app.post('/assistant/ask', signedIn, express.json({ limit: '8kb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const result = await assistant.ask(req.user, req.body && req.body.question);
    if (result.error) return res.status(result.error === 'provider' ? 502 : 200).json({ error: result.error, limit: result.limit });
    return res.json({
      answer: result.answer,
      sources: result.sources || [],
      provider: result.provider || '',
      providerLabel: result.providerLabel || '',
      remaining: result.remaining,
      limit: result.limit,
    });
  } catch (err) { next(err); }
});

/* ============================ لوحة المعلم ============================ */

// اختبار حقيقي للمزوّدين: بيبعت طلب صغير ويرجّع كود الحالة لكل مزوّد ولكل موديل Gemini
app.post('/admin/assistant/test', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const results = await assistant.providers.diagnose();
    res.json({ ok: true, results });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || 'الاختبار فشل.' });
  }
});

// إعدادات «فكر»: مفاتيح المزوّدين + عدّاد الاستخدام النهاردة
app.get('/admin/assistant', teacherOnly, async (req, res, next) => {
  try {
    const masked = await assistant.providers.masked();
    const usage = await assistant.providers.usageToday();
    res.render('admin/assistant', {
      title: 'إعدادات فكر',
      masked,
      usage,
      labels: assistant.providers.LABELS,
      providers: assistant.providers.PROVIDERS,
      ready: assistant.ready(),
      ok: req.query.ok || '',
      err: req.query.err || '',
    });
  } catch (err) { next(err); }
});

app.post('/admin/assistant', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const body = req.body || {};
    const saved = [];
    for (const p of assistant.providers.PROVIDERS) {
      const field = 'key_' + p;
      const value = String(body[field] || '').trim();
      if (value) { await assistant.providers.saveKey(p, value); saved.push(assistant.providers.LABELS[p]); }
      if (body['clear_' + p]) await assistant.providers.clearKey(p);
    }
    const msg = saved.length ? 'اتحفظ: ' + saved.join('، ') : 'مفيش مفتاح جديد اتضاف.';
    res.redirect('/admin/assistant?ok=' + encodeURIComponent(msg));
  } catch (err) {
    res.redirect('/admin/assistant?err=' + encodeURIComponent(err.message || 'الحفظ فشل.'));
  }
});


app.get('/admin', teacherOnly, async (req, res, next) => {
  try {
    const stats = await db.one(
      `SELECT (SELECT count(*)::int FROM users WHERE role = 'student' AND active AND deleted_at IS NULL) AS students,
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
              (SELECT count(*)::int FROM users u WHERE u.class_id = e.class_id AND u.role = 'student' AND u.active AND u.deleted_at IS NULL) AS total
         FROM exams e JOIN classes c ON c.id = e.class_id
        ORDER BY (e.exam_date IS NULL), e.exam_date DESC LIMIT 6`
    );
    const classes = await db.all(
      `SELECT c.*, (SELECT count(*)::int FROM users u WHERE u.class_id = c.id AND u.role='student' AND u.deleted_at IS NULL) AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    // توكن المزامنة: بيظهر للمعلم بس، وجوه صفحة مش بتتخزن في الكاش.
    const syncToken = String(process.env.SYNC_TOKEN || '').trim();
    const lastBackup = await backup.lastRun();
    const lastBackupWhen = lastBackup
      ? new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' })
          .format(new Date(lastBackup.finished_at || lastBackup.started_at))
      : '';
    res.setHeader('Cache-Control', 'private, no-store');
    const liveSession = await currentSessionFor(null);
    res.render('admin/home', {
      title: 'لوحة المعلم', stats, upcoming, pending, classes, syncToken, liveSession,
      lastBackup, lastBackupWhen, backupReady: backup.enabled(), backupKeep: backup.KEEP, backupHours: backup.EVERY_HOURS,
    });
  } catch (err) { next(err); }
});

app.post('/admin/backup', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const r = await backup.runBackup('manual');
    res.redirect('/admin?ok=' + encodeURIComponent(
      `اتعملت نسخة احتياطية: ${r.fileName} · ${(r.bytes / 1048576).toFixed(1)} ميجا · ${r.rows} صف`
    ));
  } catch (err) {
    res.redirect('/admin?err=' + encodeURIComponent('فشلت النسخة الاحتياطية: ' + err.message));
  }
});

app.get('/admin/students', teacherOnly, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const classId = Number(req.query.class || 0) || null;
    const params = [];
    const where = ["u.role = 'student'", 'u.deleted_at IS NULL'];
    if (q) { params.push(`%${q}%`); where.push(`(u.name ILIKE $${params.length} OR u.code ILIKE $${params.length})`); }
    if (classId) { params.push(classId); where.push(`u.class_id = $${params.length}`); }
    const students = await db.all(
      `SELECT u.id, u.code, u.name, u.active, c.name AS class_name, qp.status AS qureo_status,
              qp.chapters_done, qp.chapters_total, qp.certificate_on, ce.updated_at AS cert_at,
              (SELECT round(avg(g.score)::numeric, 1) FROM grades g WHERE g.student_id = u.id AND g.score IS NOT NULL) AS avg_score
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
         LEFT JOIN qureo_progress qp ON qp.student_id = u.id
         LEFT JOIN certificates ce ON ce.student_id = u.id
        WHERE ${where.join(' AND ')} ORDER BY c.sort NULLS LAST, u.code`,
      params
    );
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const gone = await db.one("SELECT count(*)::int AS n FROM users WHERE role = 'student' AND deleted_at IS NOT NULL");
    res.render('admin/students', { title: 'الطلاب', students, classes, q, classId, deletedCount: gone ? gone.n : 0 });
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
    const exists = await db.one('SELECT 1 AS x FROM users WHERE upper(code) = $1 AND deleted_at IS NULL', [code]);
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

// شاشة إضافة طالب: الكود بيتولّد بالترتيب، وكلمة السر هي الموحدة بتاعة الفصل
app.get('/admin/students/new', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    if (!classes.length) return res.redirect('/admin');
    let classId = Number(req.query.class) || classes[0].id;
    if (!classes.some((c) => c.id === classId)) classId = classes[0].id;
    const addedId = Number(req.query.added) || 0;
    const added = addedId
      ? await db.one(
        `SELECT u.id, u.code, u.name, u.class_id, u.initial_password, c.name AS class_name
           FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = $1`, [addedId])
      : null;
    const suggested = await studentAdmin.nextCode(classId);
    const counts = await studentAdmin.classCounts();
    res.render('admin/student-new', {
      title: 'إضافة طالب',
      classes, classId, suggested, added, counts,
      err: String(req.query.err || ''),
    });
  } catch (err) { next(err); }
});

app.post('/admin/students/new', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/students/new?class=' + (classId || '');
    try {
      const r = await studentAdmin.addStudent({ classId, name: req.body.name, code: req.body.code });
      return res.redirect('/admin/students/new?class=' + r.classId + '&added=' + r.id);
    } catch (err) {
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أضيف الطالب.'));
    }
  } catch (err) { next(err); }
});

async function studentCounts() {
  const rows = await db.all(
    `SELECT class_id, count(*)::int AS n FROM users WHERE role = 'student' AND deleted_at IS NULL GROUP BY class_id`, []);
  const map = {};
  rows.forEach((r) => { map[r.class_id] = r.n; });
  return map;
}

app.get('/admin/students/names', teacherOnly, async (req, res, next) => {
  try {
    const classId = Number(req.query.class) || null;
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const counts = await studentCounts();
    const target = classId || (classes[0] ? classes[0].id : null);
    const rows = target
      ? await db.all(
          `SELECT u.id, u.code, u.name FROM users u
            WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.code`, [target])
      : [];
    res.render('admin/names', {
      title: 'تحديث الأسماء', classes, classId: target, rows, counts,
      preview: null, problems: [], unknown: [], changedCount: 0,
      text: '', err2: req.query.err || '',
    });
  } catch (err) { next(err); }
});

app.post('/admin/students/names', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || null;
    const text = String(req.body.names || '');
    const apply = String(req.body.mode || 'preview') === 'apply';
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const counts = await studentCounts();
    if (!classId) return res.redirect('/admin/students/names?err=' + encodeURIComponent('اختار الفصل الأول.'));

    const rows = await db.all(
      `SELECT u.id, u.code, u.name FROM users u WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.code`,
      [classId]);
    const codes = rows.map((r) => r.code);
    const byCode = new Map(rows.map((r) => [r.code, r]));
    const parsed = names.parseNameList(text, codes);

    const preview = parsed.updates.map((u) => {
      const current = byCode.get(u.code);
      return {
        code: u.code,
        name: u.name,
        source: u.source,
        current: current ? current.name : null,
        known: !!current,
        changed: !!current && current.name !== u.name,
      };
    });
    const unknown = preview.filter((p) => !p.known).map((p) => p.code);
    const changed = preview.filter((p) => p.changed);

    if (!apply) {
      return res.render('admin/names', {
        title: 'تحديث الأسماء', classes, classId, rows, counts,
        preview, problems: parsed.problems, unknown, changedCount: changed.length,
        text, err2: '',
      });
    }

    let updated = 0;
    for (const p of preview) {
      if (!p.known) continue;
      await db.query("UPDATE users SET name = $2 WHERE code = $1 AND role = 'student'", [p.code, p.name]);
      updated += 1;
    }
    res.redirect('/admin/students/names?class=' + classId + '&ok=' + encodeURIComponent('اتحدّث اسم ' + updated + ' طالب.'));
  } catch (err) { next(err); }
});

// حذف مجموعة طلبة مرة واحدة: صفحة تأكيد فيها الأسماء، وبعدها الحذف الفعلي
app.get('/admin/students/delete-bulk', teacherOnly, async (req, res, next) => {
  try {
    const raw = [].concat(req.query.ids || []).map((x) => Number(String(x).split(',')[0])).filter((n) => n > 0);
    const ids = [...new Set(raw)].slice(0, 300);
    const back = String(req.query.back || '');
    const backUrl = /^\/admin\//.test(back) ? back : '/admin/students';
    if (!ids.length) return res.redirect(backUrl + (backUrl.includes('?') ? '&' : '?') + 'err=' + encodeURIComponent('ماختارتش أي طالب.'));
    const students = await db.all(
      `SELECT u.id, u.code, u.name, c.name AS class_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.id = ANY($1::int[]) ORDER BY c.sort NULLS LAST, u.code`, [ids]);
    const counts = await db.one(
      `SELECT (SELECT count(*)::int FROM grades WHERE student_id = ANY($1::int[])) AS grades,
              (SELECT count(*)::int FROM certificates WHERE student_id = ANY($1::int[])) AS certificates,
              (SELECT count(*)::int FROM assistant_messages WHERE student_id = ANY($1::int[])) AS messages,
              (SELECT count(*)::int FROM notifications WHERE student_id = ANY($1::int[])) AS notifications`, [ids]);
    res.render('admin/students-delete-bulk', { title: 'حذف طلبة', students, counts, back: backUrl });
  } catch (err) { next(err); }
});

app.post('/admin/students/delete-bulk', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const rawBack = String((req.body && req.body.back) || '');
    const back = /^\/admin\//.test(rawBack) ? rawBack : '/admin/students';
    const ids = [].concat(req.body.ids || []).map((x) => Number(x)).filter((n) => n > 0);
    if (!ids.length) return res.redirect(back + (back.includes('?') ? '&' : '?') + 'err=' + encodeURIComponent('ماختارتش أي طالب.'));
    const deleted = await db.all(`UPDATE users SET deleted_at = now() WHERE role = 'student' AND deleted_at IS NULL AND id = ANY($1::int[]) RETURNING name, code`, [ids]);
    res.redirect(back + (back.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent(`اتنقل ${deleted.length} طالب لسلة المحذوفين — تقدر ترجّعهم من تاب «المحذوفين».`));
  } catch (err) { next(err); }
});

// ===== سلة المحذوفين =====
// الحذف مابقاش نهائي: الصف بيفضل في users وعليه deleted_at، وكل الاستعلامات
// بتستثنيه. من هنا بس نقدر نرجّعه، أو نمسحه نهائيًا بتأكيد.
const AR_WHEN = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: U.TZ,
});

app.get('/admin/students/deleted', teacherOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT u.id, u.code, u.name, u.deleted_at, c.name AS class_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.role = 'student' AND u.deleted_at IS NOT NULL
        ORDER BY u.deleted_at DESC, u.code`
    );
    rows.forEach((r) => { r.when = r.deleted_at ? AR_WHEN.format(new Date(r.deleted_at)) : ''; });
    res.render('admin/students-deleted', { title: 'المحذوفين', rows });
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/restore', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const row = await db.one(
      `SELECT id, code, name FROM users WHERE id = $1 AND role = 'student' AND deleted_at IS NOT NULL`, [id]
    );
    if (!row) return res.redirect('/admin/students/deleted?err=' + encodeURIComponent('الطالب مش موجود في المحذوفين.'));
    const clash = await db.one('SELECT 1 AS x FROM users WHERE upper(code) = upper($1) AND deleted_at IS NULL', [row.code]);
    if (clash) {
      return res.redirect('/admin/students/deleted?err=' + encodeURIComponent(
        `مش هينفع نرجّع ${row.code} لأن فيه طالب تاني شغّال بنفس الكود دلوقتي. غيّر كود الطالب الجديد الأول.`
      ));
    }
    await db.query('UPDATE users SET deleted_at = NULL WHERE id = $1', [id]);
    res.redirect('/admin/students/deleted?ok=' + encodeURIComponent(`رجعت ${row.name} (${row.code}) — بقى في قايمة الطلبة تاني.`));
  } catch (err) { next(err); }
});

app.get('/admin/students/:id/purge', teacherOnly, async (req, res, next) => {
  try {
    const student = await db.one(
      `SELECT u.id, u.code, u.name, u.deleted_at, c.name AS class_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.id = $1 AND u.role = 'student' AND u.deleted_at IS NOT NULL`, [Number(req.params.id)]
    );
    if (!student) return res.redirect('/admin/students/deleted?err=' + encodeURIComponent('الطالب مش في المحذوفين.'));
    student.when = student.deleted_at ? AR_WHEN.format(new Date(student.deleted_at)) : '';
    const counts = await db.one(
      `SELECT (SELECT count(*)::int FROM grades WHERE student_id = $1) AS grades,
              (SELECT count(*)::int FROM certificates WHERE student_id = $1) AS certificates,
              (SELECT count(*)::int FROM assistant_messages WHERE student_id = $1) AS messages,
              (SELECT count(*)::int FROM notifications WHERE student_id = $1) AS notifications`, [student.id]);
    res.render('admin/student-purge', { title: 'حذف نهائي', student, counts });
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/purge', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const row = await db.one(
      `DELETE FROM users WHERE id = $1 AND role = 'student' AND deleted_at IS NOT NULL RETURNING code`, [id]
    );
    if (!row) return res.redirect('/admin/students/deleted?err=' + encodeURIComponent('مفيش طالب بالرقم ده في المحذوفين.'));
    res.redirect('/admin/students/deleted?ok=' + encodeURIComponent(`اتمسح ${row.code} نهائيًا — مش هينفع يترجع تاني.`));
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
    const cards = student.class_id ? await subjects.progressCards(student.id, student.class_id) : [];
    const extraSubjects = cards.filter((c) => c.key !== 'qureo');
    const cert = await certificates.metaForStudent(student.id);
    const certSubject = await certIssue.subjectNameForClass(student.class_id);
    res.render('admin/student', { title: student.name, student, qureo, grades, exams, extraSubjects, cert, certSubject });
  } catch (err) { next(err); }
});

app.get('/admin/students/:id/certificate', teacherOnly, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const student = await db.one("SELECT id, code FROM users WHERE id = $1 AND role = 'student'", [id]);
    if (!student) return res.status(404).send('الطالب مش موجود.');
    const file = await certificates.fileForStudent(id);
    if (!file) return res.status(404).send('مفيش صورة شهادة محفوظة للطالب ده.');
    const ext = file.mime_type === 'application/pdf' ? 'pdf' : (file.mime_type === 'image/jpeg' ? 'jpg' : 'png');
    const inline = String(req.query.download || '') !== '1';
    res.setHeader('Content-Type', file.mime_type || 'image/png');
    res.setHeader(
      'Content-Disposition',
      (inline ? 'inline' : 'attachment') + '; filename="masarak-certificate-' + student.code + '.' + ext + '"'
    );
    res.setHeader('Content-Length', String(file.image_data.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(file.image_data);
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/certificate/issue', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const student = await db.one(
      `SELECT u.id, u.code, u.name, u.class_id, c.name AS class_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.id = $1 AND u.role = 'student'`, [id]
    );
    if (!student) return res.status(404).send('الطالب مش موجود.');
    const out = await certIssue.issueForStudent(student);
    res.redirect('/admin/students/' + id + '?ok=' + encodeURIComponent(
      'اتصدرت شهادة ' + out.subjectName + ' للطالب، ومتاحة له على صفحته للعرض والتحميل.'
    ));
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/subject/:key', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const key = String(req.params.key || '');
    const student = await db.one("SELECT id, class_id FROM users WHERE id = $1 AND role = 'student'", [id]);
    if (!student) return res.status(404).send('الطالب مش موجود.');
    const enabled = student.class_id ? await subjects.enabledForClass(student.class_id) : [];
    if (!subjects.isEnabled(enabled, key)) {
      return res.redirect('/admin/students/' + id + '?err=' + encodeURIComponent('المادة دي مش مفعّلة للفصل.'));
    }
    await subjects.saveProgress(id, key, {
      done: req.body.done,
      total: req.body.total,
      status: req.body.status,
      note: req.body.note,
    });
    res.redirect('/admin/students/' + id + '?ok=' + encodeURIComponent('اتحدّث تقدّم المادة.'));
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
    const rows = await db.query("SELECT id FROM users WHERE role = 'student' AND deleted_at IS NULL");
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

/* ===================== تحديث أسماء الطلاب ===================== */

app.get('/admin/progress', teacherOnly, async (req, res, next) => {
  try {
    const classId = Number(req.query.class || 0) || null;
    const q = String(req.query.q || '').trim();
    const sort = String(req.query.sort || 'code');
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id', []);
    const params = [];
    const where = ["u.role = 'student'", 'u.deleted_at IS NULL'];
    if (classId) { params.push(classId); where.push(`u.class_id = $${params.length}`); }
    if (q) {
      params.push('%' + q + '%');
      where.push(`(u.name ILIKE $${params.length} OR u.code ILIKE $${params.length} OR coalesce(u.qureo_username,'') ILIKE $${params.length})`);
    }
    const order = {
      code: 'c.sort, u.code',
      name: 'u.name',
      chapters: 'coalesce(q.chapters_done,0) DESC, u.code',
      last: 'q.last_activity DESC NULLS LAST, u.code',
      sprix: 'coalesce(sp.done,0) DESC, u.code',
    }[sort] || 'c.sort, u.code';
    const students = await db.all(
      `SELECT u.id, u.code, u.name, u.qureo_username, c.name AS class_name,
              q.chapters_done, q.chapters_total, q.status, q.diamonds, q.diamonds_total,
              q.last_activity, q.synced_at, q.sync_error,
              sp.done AS sprix_done, sp.total AS sprix_total, sp.status AS sprix_status
         FROM users u
         LEFT JOIN classes c ON c.id = u.class_id
         LEFT JOIN qureo_progress q ON q.student_id = u.id
         LEFT JOIN subject_progress sp ON sp.student_id = u.id AND sp.subject_key = 'sprix'
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}`,
      params
    );
    const withCreds = students.filter((x) => x.qureo_username).length;
    const lastRun = await qureoSync.lastRun();
    const counts = await studentCounts();
    res.render('admin/progress', {
      title: 'تقدم الطلاب', students, classes, classId, q, sort, withCreds, lastRun, counts,
      encReady: require('./src/secrets').hasKey(),
      tokenReady: !!process.env.SYNC_TOKEN,
    });
  } catch (err) { next(err); }
});

app.post('/admin/qureo/sync', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const raw = String(req.body.limit || '3');
    const limit = raw === 'all' ? 500 : Math.max(1, Math.min(200, Number(raw) || 3));
    const result = await qureoSync.runSync({ limit, trigger: 'admin' });
    const msg = `اتحدّث ${result.ok} طالب · فشل ${result.failed}` + (result.stopped ? ` · وقف: ${result.stopped}` : '');
    res.redirect('/admin/progress?ok=' + encodeURIComponent(msg));
  } catch (err) { next(err); }
});

// التحقق من توكن المزامنة (هيدر x-sync-token أو Authorization: Bearer أو ?token=)
function syncTokenOk(req) {
  const crypto = require('crypto');
  const expected = String(process.env.SYNC_TOKEN || '');
  if (!expected) return { ok: false, status: 503, error: 'SYNC_TOKEN مش متظبط على السيرفر.' };
  const given = String(
    req.get('x-sync-token') ||
    (req.get('authorization') || '').replace(/^Bearer\s+/i, '') ||
    req.query.token || ''
  );
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'توكن غلط.' };
  }
  return { ok: true };
}

// قايمة الطلبة اللي عندهم بيانات QUREO — للمزامنة من جهاز المستر. كلمات السر بتفك هنا وبترجع للتوكين بس.
app.get('/api/qureo/credentials', async (req, res) => {
  const auth = syncTokenOk(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  try {
    if (!secrets.hasKey()) return res.status(503).json({ error: 'QUREO_ENC_KEY مش متظبط على السيرفر.' });
    const rows = await db.all(
      `SELECT u.code, u.qureo_username, u.qureo_password_enc
         FROM users u
        WHERE u.role = 'student' AND u.active AND u.deleted_at IS NULL AND NOT u.qureo_sync_disabled
          AND u.qureo_username IS NOT NULL AND u.qureo_username <> ''
          AND u.qureo_password_enc IS NOT NULL
        ORDER BY u.code`,
      []
    );
    const items = [];
    for (const r of rows) {
      try {
        items.push({ code: r.code, qureo_username: r.qureo_username, qureo_password: secrets.decrypt(r.qureo_password_enc) });
      } catch (err) {
        console.error('[qureo-credentials] فك تشفير فشل للطالب', r.code);
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({ count: items.length, items });
  } catch (err) {
    console.error('[qureo-credentials]', err);
    res.status(500).json({ error: err.message });
  }
});

// استيراد بيانات دخول QUREO (JSON أو نص CSV) — بتتخزن مشفّرة، ومفيش أسرار في الرد.
app.post('/api/qureo/credentials', express.json({ limit: '2mb' }), async (req, res) => {
  const auth = syncTokenOk(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  try {
    if (!secrets.hasKey()) return res.status(503).json({ error: 'QUREO_ENC_KEY مش متظبط على السيرفر.' });
    let items = Array.isArray(req.body && req.body.items) ? req.body.items : null;
    if (!items && req.body && typeof req.body.csv === 'string') items = csv.parseCredentialsCsv(req.body.csv);
    if (!items) return res.status(400).json({ error: 'ابعت {items:[{code,username,password}]} أو {csv:"..."}.' });
    const users = await db.all("SELECT id, code FROM users WHERE role = 'student' AND deleted_at IS NULL", []);
    const byCode = new Map(users.map((u) => [u.code, u.id]));
    let saved = 0;
    const unknown = [];
    for (const it of items) {
      const code = String((it && it.code) || '').trim().toUpperCase();
      const username = String((it && (it.username || it.qureo_username || it.qureo_id)) || '').trim();
      const password = String((it && it.password) || '');
      const id = byCode.get(code);
      if (!id || !username) { unknown.push(code || '?'); continue; }
      await qureoSync.saveCredentials(id, username, password || null);
      saved += 1;
    }
    res.json({ saved, unknown: unknown.slice(0, 50), unknown_count: unknown.length, total_items: items.length });
  } catch (err) {
    console.error('[qureo-credentials-import]', err);
    res.status(500).json({ error: err.message });
  }
});

// نتايج المزامنة من جهاز المستر: بتتكتب في qureo_progress وبتتسجل في تقرير التشغيل.
app.post('/api/qureo/results', express.json({ limit: '2mb' }), async (req, res) => {
  const auth = syncTokenOk(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  try {
    const list = Array.isArray(req.body) ? req.body : (req.body && Array.isArray(req.body.results) ? req.body.results : null);
    if (!list) return res.status(400).json({ error: 'ابعت مصفوفة نتايج أو {results:[...]}.' });
    const users = await db.all("SELECT id, code, name FROM users WHERE role = 'student' AND deleted_at IS NULL", []);
    const byCode = new Map(users.map((u) => [u.code, u]));
    let updated = 0;
    let failed = 0;
    const unknown = [];
    const report = [];
    for (const r of list) {
      const u = byCode.get(String((r && r.code) || '').trim().toUpperCase());
      if (!u) { unknown.push(r && r.code); continue; }
      if (r.ok) {
        const last = r.last_activity ? new Date(r.last_activity) : null;
        await db.query(
          `UPDATE qureo_progress SET chapters_done = $2, chapters_total = $3, diamonds = $4, diamonds_total = $5,
                  last_activity = $6, status = $7, synced_at = now(), sync_error = NULL, updated_at = now()
            WHERE student_id = $1`,
          [
            u.id,
            Number(r.chapters_done) || 0,
            Number(r.chapters_total) || 0,
            Number(r.diamond || r.diamonds) || 0,
            Number(r.diamond_total || r.diamonds_total) || 0,
            last && !Number.isNaN(last.getTime()) ? last : null,
            Number(r.chapters_total) && Number(r.chapters_done) >= Number(r.chapters_total) ? 'مكتمل' : (Number(r.chapters_done) > 0 ? 'جارٍ' : 'لم يبدأ'),
          ]
        );
        updated += 1;
        report.push({ code: u.code, name: u.name, ok: true, chapters: `${r.chapters_done}/${r.chapters_total}`, diamonds: `${r.diamond || r.diamonds || 0}/${r.diamond_total || r.diamonds_total || 0}`, lastActivity: r.last_activity || null, error: null });
      } else {
        await db.query('UPDATE qureo_progress SET sync_error = $2, updated_at = now() WHERE student_id = $1', [
          u.id,
          String(r.error || 'فشل').slice(0, 300),
        ]);
        failed += 1;
        report.push({ code: u.code, name: u.name, ok: false, chapters: null, diamonds: null, lastActivity: null, error: String(r.error || 'فشل').slice(0, 200) });
      }
    }
    const runId = String((req.body && req.body.runId) || '').trim();
    const tag = runId ? 'local:' + runId.slice(0, 40) : '';
    if (tag) {
      const existing = await db.one('SELECT id FROM qureo_sync_runs WHERE trigger_by = $1 ORDER BY id DESC LIMIT 1', [tag]);
      if (existing) {
        await db.query(
          `UPDATE qureo_sync_runs SET finished_at = now(), requested = requested + $2,
                  ok_count = ok_count + $3, fail_count = fail_count + $4,
                  report = coalesce(report, '[]'::jsonb) || $5::jsonb
            WHERE id = $1`,
          [existing.id, list.length, updated, failed, JSON.stringify(report)]
        );
      } else {
        await db.query(
          `INSERT INTO qureo_sync_runs (started_at, finished_at, trigger_by, requested, ok_count, fail_count, skipped, stopped, report)
           VALUES (now(), now(), $1, $2, $3, $4, $5, '', $6::jsonb)`,
          [tag, list.length, updated, failed, unknown.length, JSON.stringify(report)]
        );
      }
    } else {
      await db.query(
        `INSERT INTO qureo_sync_runs (started_at, finished_at, trigger_by, requested, ok_count, fail_count, skipped, stopped, report)
         VALUES (now(), now(), 'local', $1, $2, $3, $4, '', $5::jsonb)`,
        [list.length, updated, failed, unknown.length, JSON.stringify(report)]
      );
    }
    res.json({ updated, failed, unknown: unknown.slice(0, 50), unknown_count: unknown.length, received: list.length });
  } catch (err) {
    console.error('[qureo-results]', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/qureo/sync', express.json(), async (req, res) => {
  const auth = syncTokenOk(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  try {
    const raw = String((req.body && req.body.limit) || req.query.limit || 'all');
    const limit = raw === 'all' ? 500 : Math.max(1, Math.min(200, Number(raw) || 500));
    const result = await qureoSync.runSync({ limit, trigger: 'token' });
    res.json(result);
  } catch (err) {
    console.error('[qureo-sync]', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/admin/exams', teacherOnly, async (req, res, next) => {
  try {
    const exams = await db.all(
      `SELECT e.*, c.name AS class_name,
              (SELECT count(*)::int FROM grades g WHERE g.exam_id = e.id AND g.score IS NOT NULL) AS graded,
              (SELECT count(*)::int FROM users u WHERE u.class_id = e.class_id AND u.role = 'student' AND u.active AND u.deleted_at IS NULL) AS total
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
    const examRow = await db.one(
      `INSERT INTO exams (class_id, title, subject, details, exam_date, starts_at, duration_min, status, max_score)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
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
    await notify.notifyClass(classId, {
      kind: 'exam', title: 'امتحان جديد: ' + title.slice(0, 100),
      body: [req.body.subject, req.body.exam_date].filter(Boolean).join(' · '),
      link: '/exams', dedupe: 'exam:' + examRow.id,
    });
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
        WHERE u.class_id = $1 AND u.role = 'student' AND u.active AND u.deleted_at IS NULL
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
    const eventRow = await db.one(
      'INSERT INTO events (title, kind, event_date, class_id, note) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [title, String(req.body.kind || 'جلسة'), date, Number(req.body.class_id) || null, String(req.body.note || '')]
    );
    await notify.notifyClass(Number(req.body.class_id) || null, {
      kind: 'event', title: 'موعد جديد: ' + title.slice(0, 100),
      body: String(date || ''), link: '/dates', dedupe: 'event:' + eventRow.id,
    });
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
      `SELECT c.*, (SELECT count(*)::int FROM users u WHERE u.class_id = c.id AND u.role='student' AND u.deleted_at IS NULL) AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    const courses = await db.all('SELECT * FROM courses ORDER BY class_id, sort, id');
    const subjectsByClass = {};
    for (const c of classes) subjectsByClass[c.id] = await subjects.listForClass(c.id);
    res.render('admin/courses', { title: 'المنهج', classes, courses, subjectsByClass });
  } catch (err) { next(err); }
});

app.post('/admin/courses/subjects', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id);
    if (!classId) return res.redirect('/admin/courses?err=' + encodeURIComponent('اختار الفصل.'));
    const rows = await subjects.listForClass(classId);
    const on = new Set([].concat(req.body.enabled || []).flatMap((v) => String(v).split(',')).map((v) => v.trim()).filter(Boolean));
    for (const row of rows) await subjects.setEnabled(classId, row.subject_key, on.has(row.subject_key));
    res.redirect('/admin/courses?ok=' + encodeURIComponent('اتظبطت مواد الفصل.'));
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

// مسارات الطلبة: صفحة واحدة المعلم بيحدد منها مسار كل طالب بالاسم (سهلة من الموبايل)
app.get('/admin/tracks', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all(
      `SELECT c.id, c.name, c.grade,
              (SELECT count(*)::int FROM users u WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = c.id) AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    const pool = (classes.filter(isTrackClass).length ? classes.filter(isTrackClass) : classes)
      .slice().sort((a, b) => b.students - a.students);
    const current = pool.find((c) => c.id === Number(req.query.class)) || pool[0] || null;
    const tracks = await db.all('SELECT * FROM public.tracks ORDER BY sort, id');
    let rows = [];
    if (current) {
      rows = await db.all(
        `SELECT u.id, u.code, u.name, u.track_id FROM users u
          WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.name`, [current.id]
      );
    }
    const counts = { all: rows.length, none: rows.filter((r) => !r.track_id).length, byTrack: {} };
    tracks.forEach((t) => { counts.byTrack[t.id] = rows.filter((r) => r.track_id === t.id).length; });
    const tab = req.query.tab === 'groups' ? 'groups' : 'tracks';
    // فلتر المسار: فاضي = الكل · 0 = اللي من غير مسار · رقم = المسار ده
    const trackRaw = req.query.track == null ? '' : String(req.query.track);
    const trackFilter = trackRaw === '' ? null : Number(trackRaw);
    let groupData = { groups: [], members: [] };
    if (current) groupData = await projects.listGroups(current.id);
    // المشروعات البحثية على المسارات — نفس صفوف مجموعات المشروعات
    let researchByTrack = [];
    try { researchByTrack = await research.byTrack(); } catch (e) { researchByTrack = []; }
    const groupOf = {};
    groupData.members.forEach((m) => { groupOf[m.id] = m.group_id || ''; });
    const allRows = rows;
    if (tab === 'tracks' && trackFilter !== null) {
      rows = trackFilter === 0 ? allRows.filter((r) => !r.track_id) : allRows.filter((r) => Number(r.track_id) === trackFilter);
    }
    const activeTrack = trackFilter === null ? null
      : (trackFilter === 0 ? { id: 0, name: 'بدون مسار' } : (tracks.find((t) => t.id === trackFilter) || null));
    res.render('admin/tracks', {
      title: tab === 'groups' ? 'مجموعات المشروعات' : 'مسارات الطلبة',
      trackFilter, activeTrack,
      classes: pool, current, tracks, rows, counts, tab, groupOf,
      groups: groupData.groups, groupMembers: groupData.members, researchByTrack,
      projectMaxMb: Math.round(projects.MAX_BYTES / 1048576),
      projectChunkMb: Math.round(projects.CHUNK_BYTES / 1048576),
    });
  } catch (err) { next(err); }
});

app.get('/admin/accounts', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all(
      `SELECT c.id, c.name, c.grade,
              (SELECT count(*)::int FROM users u WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = c.id) AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    const classId = Number(req.query.class) || 0;
    const current = classes.find((c) => c.id === classId) || null;
    const withTracks = !!current && isTrackClass(current);
    const tracks = withTracks ? await db.all('SELECT * FROM public.tracks ORDER BY sort, id') : [];

    // track: فاضي = كل الصف · 0 = بدون مسار · رقم = مسار محدد
    const trackRaw = req.query.track == null ? '' : String(req.query.track);
    const trackId = trackRaw === '' ? null : Number(trackRaw);

    let rows = [];
    let counts = { all: 0, none: 0, byTrack: {} };
    if (current) {
      rows = await db.all(
        `SELECT u.id, u.code, u.name, u.active, u.initial_password, u.track_id, c.name AS class_name, t.name AS track_name
           FROM users u JOIN classes c ON c.id = u.class_id
           LEFT JOIN public.tracks t ON t.id = u.track_id
          WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.code`,
        [current.id]
      );
      counts.all = rows.length;
      counts.none = rows.filter((r) => !r.track_id).length;
      tracks.forEach((t) => { counts.byTrack[t.id] = rows.filter((r) => r.track_id === t.id).length; });
      if (withTracks && trackId !== null) {
        rows = trackId === 0 ? rows.filter((r) => !r.track_id) : rows.filter((r) => r.track_id === trackId);
      }
    }
    const currentTrack = trackId === null ? null : (tracks.find((t) => t.id === trackId) || (trackId === 0 ? { id: 0, name: 'بدون مسار' } : null));

    res.render('admin/accounts', {
      title: 'كشف الحسابات', rows, classes, current, tracks, withTracks, currentTrack, counts,
    });
  } catch (err) { next(err); }
});

// حذف طالب نهائيًا: صفحة تأكيد بتوري الاسم واللي هيتمسح
app.get('/admin/students/:id/delete', teacherOnly, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const student = await db.one(
      `SELECT u.id, u.code, u.name, c.name AS class_name, t.name AS track_name
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
         LEFT JOIN public.tracks t ON t.id = u.track_id
        WHERE u.id = $1 AND u.role = 'student'`, [id]
    );
    if (!student) return res.status(404).send('الطالب مش موجود.');
    const counts = await db.one(
      `SELECT (SELECT count(*)::int FROM grades WHERE student_id = $1) AS grades,
              (SELECT count(*)::int FROM certificates WHERE student_id = $1) AS certificates,
              (SELECT count(*)::int FROM assistant_messages WHERE student_id = $1) AS messages,
              (SELECT count(*)::int FROM notifications WHERE student_id = $1) AS notifications`, [id]
    );
    const back = String(req.query.back || '');
    res.render('admin/student-delete', {
      title: 'حذف طالب', student, counts,
      back: /^\/admin\//.test(back) ? back : '/admin/students',
    });
  } catch (err) { next(err); }
});

app.post('/admin/students/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const student = await db.one(`SELECT code, name FROM users WHERE id = $1 AND role = 'student' AND deleted_at IS NULL`, [id]);
    if (!student) return res.redirect('/admin/tracks?err=' + encodeURIComponent('الطالب مش موجود.'));
    // الحذف بقى سلة محذوفين: بنحط deleted_at بدل ما نمسح الصف، فكل بياناته
    // (الدرجات، الشهادات، رسايل فكر، الإشعارات، تقدّم QUREO والمواد) بتفضل
    // مكانها وترجع زي ما هي لو رجّعناه. الحذف النهائي من تاب «المحذوفين» بس.
    await db.query(`UPDATE users SET deleted_at = now() WHERE id = $1 AND role = 'student' AND deleted_at IS NULL`, [id]);
    const rawBack = String((req.body && req.body.back) || '');
    const back = /^\/admin\//.test(rawBack) ? rawBack : '/admin/students';
    res.redirect(back + (back.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent(`اتنقل لسلة المحذوفين: ${student.name} (${student.code}) — ترجّعه من تاب «المحذوفين».`));
  } catch (err) { next(err); }
});

// تعيين مسار لطالب واحد
app.post('/admin/students/:id/track', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const raw = String(req.body.track_id || '');
    const trackId = raw === '' || raw === '0' ? null : Number(raw);
    await db.query('UPDATE users SET track_id = $2 WHERE id = $1 AND role = $3', [id, trackId, 'student']);
    const back = String(req.body.back || '');
    res.redirect(back || '/admin/accounts');
  } catch (err) { next(err); }
});

// تعيين مسار لمجموعة طلبة مرة واحدة
app.post('/admin/accounts/tracks/assign', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const back = String(req.body.back || '/admin/accounts');
    const raw = String(req.body.track_id || '');
    const trackId = raw === '' || raw === '0' ? null : Number(raw);
    const ids = [].concat(req.body.ids || []).map(Number).filter((n) => n > 0);
    // تغيير فردي من قائمة الطالب نفسه (row_<id> = track_id)
    const singles = Object.keys(req.body)
      .filter((k) => /^row_\d+$/.test(k))
      .map((k) => ({ id: Number(k.slice(4)), value: String(req.body[k] || '') }));
    for (const one of singles) {
      if (!one.id) continue;
      const val = one.value === '' || one.value === '0' ? null : Number(one.value);
      await db.query('UPDATE users SET track_id = $2 WHERE id = $1 AND role = $3', [one.id, val, 'student']);
    }
    // تغيير المجموعة من نفس القائمة (grp_<id> = group_id)
    const groupFields = Object.keys(req.body).filter((k) => /^grp_\d+$/.test(k));
    let groupChanges = 0;
    for (const k of groupFields) {
      const id = Number(k.slice(4));
      if (!id) continue;
      const rawVal = String(req.body[k] || '');
      const gid = rawVal === '' || rawVal === '0' ? null : Number(rawVal);
      await db.query('UPDATE users SET group_id = $2 WHERE id = $1 AND role = $3', [id, gid, 'student']);
      groupChanges++;
    }
    if (!ids.length) {
      const done = singles.length + groupChanges;
      return res.redirect(back + (back.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent(
        done ? `اتحدّث ${done} طالب.` : 'اختار طالب واحد على الأقل أو غيّر من القائمة.'
      ));
    }
    for (const id of ids) {
      await db.query('UPDATE users SET track_id = $2 WHERE id = $1 AND role = $3', [id, trackId, 'student']);
    }
    res.redirect(back + (back.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent(`اتعيّن المسار لـ ${ids.length} طالب.`));
  } catch (err) { next(err); }
});

// إضافة مجموعة جديدة بالاسم اللي المعلم بيكتبه
app.post('/admin/tracks/groups/add', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    if (!classId) return res.redirect('/admin/tracks');
    try {
      const g = await projects.createGroup(classId, req.body.name);
      return res.redirect(back + '&ok=' + encodeURIComponent('اتضافت المجموعة: ' + g.name));
    } catch (err) {
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أضيف المجموعة.'));
    }
  } catch (err) { next(err); }
});

// مسح مجموعة (الطلبة بيرجعوا «مش محدد»)
app.post('/admin/tracks/groups/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    await projects.deleteGroup(Number(req.params.id));
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    res.redirect(back + '&ok=' + encodeURIComponent('اتمسحت المجموعة.'));
  } catch (err) { next(err); }
});

// حفظ بيانات المجموعات ومهام الطلبة
app.post('/admin/tracks/groups/save', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    if (!classId) return res.redirect('/admin/tracks');
    await projects.saveGroups(classId, req.body || {});
    res.redirect(back + '&ok=' + encodeURIComponent('اتحفظت بيانات المجموعات.'));
  } catch (err) { next(err); }
});

// هل الطلب جاي من جافاسكريبت (حفظ تلقائي) ولا من فورم عادي؟
function wantsJson(req) {
  return String(req.get('x-requested-with') || '').toLowerCase() === 'fetch'
    || String(req.get('accept') || '').indexOf('application/json') !== -1;
}

// إضافة طلبة لمجموعة من داخل كارت المجموعة نفسه (من 1 لـ6 في المرة)
app.post('/admin/tracks/groups/:id/members/add', teacherOnly, express.json({ limit: '64kb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    if (!classId) return res.redirect('/admin/tracks');
    const ids = [].concat(req.body.member_ids || []);
    const json = wantsJson(req);
    try {
      const r = await projects.addMembers(classId, Number(req.params.id), ids);
      if (json) return res.json({ ok: true, added: r.added, members: r.members || [] });
      const msg = r.added ? `اتضاف ${r.added} طالب للمجموعة.` : 'الطلبة المحددين كانوا في المجموعة خلاص.';
      return res.redirect(back + '&ok=' + encodeURIComponent(msg));
    } catch (err) {
      if (json) return res.status(400).json({ ok: false, error: err.message || 'مقدرتش أضيف الطلبة.' });
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أضيف الطلبة.'));
    }
  } catch (err) { next(err); }
});

// شيل طالب من المجموعة (بيرجع «بدون مجموعة» — مش بيتمسح من الصف)
app.post('/admin/tracks/groups/:id/members/:uid/remove', teacherOnly, express.json({ limit: '64kb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    if (!classId) return res.redirect('/admin/tracks');
    const json = wantsJson(req);
    try {
      const n = await projects.removeMember(classId, Number(req.params.id), Number(req.params.uid));
      if (json) return res.json({ ok: true, removed: n });
      const msg = n ? 'اتشال الطالب من المجموعة.' : 'الطالب مش موجود في المجموعة دي.';
      return res.redirect(back + '&ok=' + encodeURIComponent(msg));
    } catch (err) {
      if (json) return res.status(400).json({ ok: false, error: err.message || 'مقدرتش أشيل الطالب.' });
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أشيل الطالب.'));
    }
  } catch (err) { next(err); }
});

// حفظ تلقائي لحقول المجموعة (اسم المجموعة، المشروع، الأسئلة)
app.post('/admin/tracks/groups/:id/autosave', teacherOnly, express.json({ limit: '64kb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number((req.body && req.body.class_id) || 0) || Number(req.query.class) || 0;
    if (!classId) return res.status(400).json({ ok: false, error: 'الصف مش محدد.' });
    const b = req.body || {};
    await projects.saveGroupFields(classId, Number(req.params.id), {
      name: b.name, project_title: b.project_title, main_question: b.main_question, sub_questions: b.sub_questions,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'مقدرتش أحفظ.' });
  }
});

// حفظ تلقائي لـ«المطلوب من الطالب»
app.post('/admin/tracks/groups/:id/task', teacherOnly, express.json({ limit: '64kb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const classId = Number(b.class_id || 0);
    const userId = Number(b.user_id || 0);
    if (!classId || !userId) return res.status(400).json({ ok: false, error: 'البيانات ناقصة.' });
    await projects.saveMemberTask(classId, userId, b.task);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'مقدرتش أحفظ.' });
  }
});

// ===== المشروع البحثي — البرمجة والذكاء الاصطناعي (قسم مستقل) =====
app.get('/admin/research', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all(
      `SELECT c.id, c.name, c.grade,
              (SELECT count(*)::int FROM users u WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = c.id) AS students
         FROM classes c ORDER BY c.sort, c.id`
    );
    const withStudents = classes.filter((c) => c.students > 0).sort((a, b) => b.students - a.students);
    // المشروع البحثي لمادة البرمجة والذكاء الاصطناعي لتانية ثانوي بس — باقي الصفوف مش داخلة هنا
    const onlySecond = withStudents.filter((c) => String(c.name || '').indexOf('ثانية ثانوي') !== -1);
    const pool = onlySecond.length ? onlySecond : withStudents;
    const current = pool.find((c) => c.id === Number(req.query.class)) || pool[0] || null;
    const tab = ['students', 'new', 'projects'].indexOf(req.query.tab) !== -1 ? req.query.tab : 'students';
    const tracks = await research.listTracks();
    const defaultTrackId = await research.defaultTrackId();
    // المشاريع بتتقرأ من نفس جدول مجموعات المشروعات (مفيش مصدر تاني)، وبتظهر كلها مش الصف الحالي بس
    const projectList = await research.listProjects(null);
    const studentList = current ? await research.listStudents(current.id) : [];
    res.render('admin/research', {
      title: 'المشروع البحثي — البرمجة والذكاء الاصطناعي',
      classes: pool, current, tab,
      projects: projectList, students: studentList,
      tracks, defaultTrackId,
      subSlots: research.SUB_SLOTS,
    });
  } catch (err) { next(err); }
});

app.post('/admin/research/create', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/research?class=' + classId + '&tab=projects';
    if (!classId) return res.redirect('/admin/research');
    try {
      const r = await research.createProject(classId, req.body || {});
      return res.redirect(back + '&ok=' + encodeURIComponent('اتحفظ المشروع: ' + r.name + ' — ' + r.members + ' طالب.'));
    } catch (err) {
      return res.redirect('/admin/research?class=' + classId + '&tab=new&err=' + encodeURIComponent(err.message || 'مقدرتش أحفظ المشروع.'));
    }
  } catch (err) { next(err); }
});

app.post('/admin/research/:id/update', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/research?class=' + classId + '&tab=projects';
    if (!classId) return res.redirect('/admin/research');
    try {
      await research.updateProject(Number(req.params.id), classId, req.body || {});
      return res.redirect(back + '&ok=' + encodeURIComponent('اتحدّث المشروع.'));
    } catch (err) {
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أعدّل المشروع.'));
    }
  } catch (err) { next(err); }
});

app.post('/admin/research/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const classId = Number(req.body.class_id) || 0;
    const back = '/admin/research?class=' + classId + '&tab=projects';
    try {
      await research.deleteProject(Number(req.params.id));
      return res.redirect(back + '&ok=' + encodeURIComponent('اتمسح المشروع.'));
    } catch (err) {
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'مقدرتش أمسح المشروع.'));
    }
  } catch (err) { next(err); }
});

// تشخيص مؤقت: أرقام استهلاك «فكر» (للمعلم فقط)
app.get('/admin/_usage_diag', teacherOnly, async (req, res, next) => {
  try {
    const tz = "AT TIME ZONE 'Africa/Cairo'";
    const days = await db.all(
      `SELECT (created_at ${tz})::date AS d,
              count(*) FILTER (WHERE role = 'user')::int AS msgs,
              count(*) FILTER (WHERE role = 'assistant')::int AS answers,
              count(DISTINCT student_id) FILTER (WHERE role = 'user')::int AS students
         FROM assistant_messages
        WHERE created_at >= now() - interval '21 days'
        GROUP BY 1 ORDER BY 1 DESC`
    );
    const totals = await db.one(
      `SELECT (SELECT count(*)::int FROM assistant_messages WHERE role='user' AND (created_at ${tz})::date = (now() ${tz})::date) AS today_msgs,
              (SELECT count(DISTINCT student_id)::int FROM assistant_messages WHERE role='user' AND (created_at ${tz})::date = (now() ${tz})::date) AS today_students,
              (SELECT count(*)::int FROM assistant_messages WHERE role='user' AND created_at >= now() - interval '7 days') AS week_msgs,
              (SELECT count(*)::int FROM assistant_messages WHERE role='assistant' AND created_at >= now() - interval '7 days') AS week_answers,
              (SELECT count(DISTINCT student_id)::int FROM assistant_messages WHERE role='user' AND created_at >= now() - interval '7 days') AS week_students,
              (SELECT count(DISTINCT student_id)::int FROM assistant_messages WHERE role='user') AS ever_students,
              (SELECT count(*)::int FROM users WHERE role='student' AND deleted_at IS NULL) AS all_students,
              (SELECT min(created_at) FROM assistant_messages) AS first_msg,
              (SELECT count(*)::int FROM assistant_messages WHERE role='user') AS all_msgs`
    );
    const topStudentDay = await db.all(
      `SELECT u.name, u.code, (m.created_at ${tz})::date AS d, count(*)::int AS n
         FROM assistant_messages m JOIN users u ON u.id = m.student_id
        WHERE m.role='user' AND m.created_at >= now() - interval '30 days'
        GROUP BY 1,2,3 ORDER BY n DESC LIMIT 5`
    );
    const topMinutes = await db.all(
      `SELECT date_trunc('minute', created_at) AS minute, count(*)::int AS n
         FROM assistant_messages WHERE role='user' AND created_at >= now() - interval '7 days'
        GROUP BY 1 ORDER BY n DESC LIMIT 3`
    );
    const topStudentMinutes = await db.all(
      `SELECT student_id, date_trunc('minute', created_at) AS minute, count(*)::int AS n
         FROM assistant_messages WHERE role='user' AND created_at >= now() - interval '7 days'
        GROUP BY 1,2 ORDER BY n DESC LIMIT 3`
    );
    const tokens = await db.all(
      `SELECT provider, role,
              count(*)::int AS calls,
              COALESCE(sum(tokens_in),0)::int AS tin,
              COALESCE(sum(tokens_out),0)::int AS tout,
              count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS calls7,
              COALESCE(sum(tokens_in) FILTER (WHERE created_at >= now() - interval '7 days'),0)::int AS tin7,
              COALESCE(sum(tokens_out) FILTER (WHERE created_at >= now() - interval '7 days'),0)::int AS tout7
         FROM assistant_usage GROUP BY 1,2 ORDER BY 1,2`
    );
    const errors = await db.all(
      `SELECT path, status, count(*)::int AS n, max(created_at) AS last_at
         FROM analytics_events
        WHERE created_at >= now() - interval '7 days' AND (path ILIKE '%assistant%' OR path ILIKE '%ask%')
        GROUP BY 1,2 ORDER BY n DESC LIMIT 20`
    );
    const limits = assistant.LIMITS;
    const model = assistant.provider.model();
    res.json({ now: new Date().toISOString(), days, totals, topStudentDay, topMinutes, topStudentMinutes, tokens, errors, limits, model });
  } catch (err) { next(err); }
});

// رفع على أجزاء: بداية جلسة → أجزاء → تجميع وتخزين
function csrfHeaderOk(req) {
  const sent = String(req.get('x-csrf-token') || '');
  const expected = req.sid ? auth.csrfFor(req.sid) : '';
  return !!(sent && expected && sent === expected);
}

app.post('/admin/projects/upload/start', teacherOnly, express.json({ limit: '64kb' }), async (req, res, next) => {
  try {
    if (!csrfHeaderOk(req) && !(req.body && req.body._csrf)) return res.status(403).json({ ok: false, error: 'الجلسة انتهت — حدّث الصفحة.' });
    if (!storage.enabled()) return res.status(503).json({ ok: false, error: 'التخزين الخارجي مش مضبوط على السيرفر.' });
    projects.sweepUploads().catch(() => {});
    const b = req.body || {};
    const r = await projects.startUpload({
      userId: req.user.id,
      classId: Number(b.class_id) || 0,
      groupId: Number(b.group_id) || 0,
      title: b.title || '',
      filename: b.filename || 'file',
      mime: b.mime || '',
      totalBytes: Number(b.total_bytes) || 0,
      totalChunks: Number(b.total_chunks) || 0,
      sha256: b.sha256 || '',
    });
    res.json({ ok: true, upload_id: r.uploadId, chunk_bytes: r.chunkBytes, total_chunks: r.totalChunks });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'مقدرتش أبدأ الرفع.' });
  }
});

app.post('/admin/projects/upload/chunk', teacherOnly, express.raw({ type: '*/*', limit: '12mb' }), async (req, res, next) => {
  try {
    if (!csrfHeaderOk(req)) return res.status(403).json({ ok: false, error: 'الجلسة انتهت — حدّث الصفحة.' });
    const uploadId = String(req.query.upload_id || '');
    const index = Number(req.query.index);
    const session = await projects.getUpload(uploadId);
    if (!session) return res.status(404).json({ ok: false, error: 'جلسة الرفع مش موجودة.' });
    const r = await projects.putChunk(uploadId, index, req.body);
    res.json({ ok: true, received: r.received, total: r.total });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'الجزء ما وصلش.' });
  }
});

app.post('/admin/projects/upload/finish', teacherOnly, express.json({ limit: '1mb' }), async (req, res, next) => {
  try {
    if (!csrfHeaderOk(req) && !(req.body && req.body._csrf)) return res.status(403).json({ ok: false, error: 'الجلسة انتهت — حدّث الصفحة.' });
    const uploadId = String((req.body && req.body.upload_id) || req.query.upload_id || '');
    const r = await projects.finishUpload(uploadId);
    res.json({ ok: true, id: r.id, kind: r.kind, bytes: r.bytes, sha256: r.sha256 });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'التجميع فشل.' });
  }
});

app.post('/admin/projects/upload/cancel', teacherOnly, express.json({ limit: '64kb' }), async (req, res, next) => {
  try {
    if (!csrfHeaderOk(req) && !(req.body && req.body._csrf)) return res.status(403).json({ ok: false });
    await projects.cleanupUpload(String((req.body && req.body.upload_id) || ''));
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// رفع ملف مشروع (PDF / PowerPoint / HTML / ZIP) — بييجي base64 في JSON
app.post('/admin/projects/upload', teacherOnly, express.json({ limit: '12mb' }), auth.checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const classId = Number(b.class_id) || 0;
    const groupId = Number(b.group_id) || 0;
    const back = '/admin/tracks?class=' + classId + '&tab=groups';
    const wantsJson = /json/.test(String(req.get('accept') || ''));
    try {
      const r = await projects.addFile({
        classId, groupId,
        title: b.title || '',
        filename: b.filename || 'file',
        mime: b.mime || '',
        data: b.data || '',
      });
      if (wantsJson) return res.json({ ok: true, id: r.id, kind: r.kind, bytes: r.bytes, sha256: r.sha256 });
      return res.redirect(back + '&ok=' + encodeURIComponent('اترفع الملف: ' + (b.title || b.filename)));
    } catch (err) {
      if (wantsJson) return res.status(400).json({ ok: false, error: err.message || 'الرفع فشل.' });
      return res.redirect(back + '&err=' + encodeURIComponent(err.message || 'الرفع فشل.'));
    }
  } catch (err) { next(err); }
});

// مسح ملف مشروع
app.post('/admin/projects/file/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const file = await projects.getFile(Number(req.params.id));
    await projects.removeFile(Number(req.params.id));
    const back = file ? '/admin/tracks?class=' + file.class_id + '&tab=groups' : '/admin/tracks';
    res.redirect(back + '&ok=' + encodeURIComponent('اتمسح الملف.'));
  } catch (err) { next(err); }
});

// ملف المشروع: عرض جوه الصفحة (inline) أو تحميل (?dl=1)
app.get('/projects/file/:id', signedIn, async (req, res, next) => {
  try {
    const file = await projects.getFile(Number(req.params.id));
    if (!file) return res.status(404).send('الملف مش موجود.');
    if (req.user.role !== 'teacher') {
      // الصلاحية على السيرفر: نفس الفصل، وبالنسبة لملفات المشروعات نفس المجموعة كمان
      const sameClass = Number(file.class_id) === Number(req.user.class_id);
      const sameGroup = file.group_id == null || Number(file.group_id) === Number(req.user.group_id || 0);
      if (!sameClass || !sameGroup) {
        return res.status(403).send(sameClass ? 'الملف مش تبع مجموعتك.' : 'الملف مش تبع فصلك.');
      }
    }
    const download = String(req.query.dl || '') === '1';
    if (file.storage === 'gh' && file.gh_asset_id) {
      // الملف متخزن بره القاعدة: بنعمله stream من المخزن على طول (مفيش تحميل في الذاكرة)
      let asset;
      try {
        asset = await storage.openAsset(file.gh_asset_id);
      } catch (err) {
        console.error('[projects] تعذّر فتح الملف من المخزن', file.id, err.message);
        return res.status(502).send('مقدرتش أجيب الملف دلوقتي — جرّب تاني بعد شوية.');
      }
      if (asset.length && Number(file.byte_size) && asset.length !== Number(file.byte_size)) {
        console.error('[projects] حجم الملف في المخزن مختلف', file.id, asset.length, file.byte_size);
        return res.status(500).send('الملف ده فيه مشكلة في التخزين — كلّم المستر يرفعه تاني.');
      }
      res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
      if (file.byte_size) res.setHeader('Content-Length', String(file.byte_size));
      if (file.sha256) {
        res.setHeader('ETag', '"sha256-' + String(file.sha256).slice(0, 32) + '"');
        res.setHeader('X-Content-SHA256', file.sha256);
      }
      res.setHeader('Cache-Control', 'private, max-age=600');
      const safe = encodeURIComponent(file.file_name || 'file');
      res.setHeader('Content-Disposition', (download ? 'attachment' : 'inline') + "; filename*=UTF-8''" + safe);
      if (file.kind === 'html' && !download) {
        res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups allow-modals');
      }
      asset.stream.on('error', (err) => {
        console.error('[projects] stream error', file.id, err.message);
        res.destroy(err);
      });
      return asset.stream.pipe(res);
    }
    // فحص السلامة: الملف اللي هنبعته لازم يكون بنفس الحجم والبصمة اللي اتخزنوا وقت الرفع
    const check = projects.checkIntegrity(file);
    if (!check.ok) {
      console.error('[projects] ملف تالف', file.id, 'size', check.bytes, '/', file.byte_size, 'hash', check.hash, '/', file.sha256);
      return res.status(500).send('الملف ده فيه مشكلة في التخزين — كلّم المستر يرفعه تاني.');
    }
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', file.data.length);
    res.setHeader('ETag', '"sha256-' + check.hash.slice(0, 32) + '"');
    res.setHeader('X-Content-SHA256', check.hash);
    res.setHeader('Cache-Control', 'private, max-age=600');
    const safeName = encodeURIComponent(file.file_name || 'file');
    res.setHeader('Content-Disposition', (download ? 'attachment' : 'inline') + "; filename*=UTF-8''" + safeName);
    if (file.kind === 'html' && !download) {
      // HTML بيتعرض في iframe مقفول (sandbox) — مفيش وصول لكوكيز المنصة
      res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups allow-modals");
    }
    return res.end(file.data);
  } catch (err) { next(err); }
});

// صفحة المشروعات للطالب: مجموعته + ملفاتها + المطلوب منه
app.get('/projects', studentOnly, async (req, res, next) => {
  try {
    const data = await projects.forStudent(req.user);
    res.render('student/projects', {
      title: 'المشروعات',
      group: data.group,
      files: data.files,
      myTask: data.task,
    });
  } catch (err) { next(err); }
});

// إضافة مسار جديد من اللوحة
app.post('/admin/tracks/add', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 60);
    const subject = String(req.body.subject || '').trim().slice(0, 60);
    const sort = Number(req.body.sort) || 0;
    const back = String(req.body.back || '/admin/accounts');
    if (!name) return res.redirect(back + (back.includes('?') ? '&' : '?') + 'err=' + encodeURIComponent('اسم المسار مطلوب.'));
    await db.query('INSERT INTO public.tracks (name, subject, sort) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING', [name, subject, sort]);
    res.redirect(back + (back.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent('اتضاف المسار: ' + name));
  } catch (err) { next(err); }
});

// كشف الحسابات PDF لكل صف
app.get('/admin/accounts.pdf', teacherOnly, async (req, res, next) => {
  try {
    const classId = Number(req.query.class) || 0;
    const cls = classId ? await db.one('SELECT id, name, grade FROM classes WHERE id = $1', [classId]) : null;
    if (!cls) return res.status(400).send('اختار الصف الأول.');
    const withTracks = isTrackClass(cls);
    const trackRaw = req.query.track == null ? '' : String(req.query.track);
    const trackId = withTracks && trackRaw !== '' ? Number(trackRaw) : null;

    let trackName = '';
    if (trackId !== null) {
      if (trackId === 0) trackName = 'بدون مسار';
      else {
        const t = await db.one('SELECT name FROM public.tracks WHERE id = $1', [trackId]);
        trackName = t ? t.name : '';
      }
    }

    let rows = await db.all(
      `SELECT u.name, u.code, u.initial_password, u.track_id FROM users u
        WHERE u.role = 'student' AND u.deleted_at IS NULL AND u.class_id = $1 ORDER BY u.code`,
      [cls.id]
    );
    if (trackId !== null) {
      rows = trackId === 0 ? rows.filter((r) => !r.track_id) : rows.filter((r) => r.track_id === trackId);
    }

    const key = [cls.id, trackId === null ? 'all' : trackId,
      rows.map((r) => [r.code, r.initial_password || ''].join(':')).join('|')].join('#');
    let pdf = pdfCacheGet(key);
    if (!pdf) {
      pdf = await accountsPdf.buildPdf({
        className: cls.name + (trackName ? ' — ' + trackName : ''),
        rows: rows.map((r) => ({ name: r.name, code: r.code, password: r.initial_password || '' })),
      });
      pdfCacheSet(key, pdf);
    }
    const safeName = 'كشف-حسابات-' + String(cls.name).replace(/\s+/g, '-') +
      (trackName ? '-' + String(trackName).replace(/\s+/g, '-') : '') + '.pdf';
    const asciiName = 'accounts-' + cls.id + (trackName ? '-' + (trackId === 0 ? 'none' : trackId) : '') + '.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdf.length);
    res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.end(pdf);
  } catch (err) { next(err); }
});

app.get('/admin/accounts.csv', teacherOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT u.code, u.name, c.name AS class_name, u.initial_password
         FROM users u LEFT JOIN classes c ON c.id = u.class_id
        WHERE u.role = 'student' AND u.deleted_at IS NULL ORDER BY c.sort NULLS LAST, u.code`
    );
    const csv = U.toCsv([['الكود', 'الاسم', 'الفصل', 'كلمة السر الأولية'], ...rows.map((r) => [r.code, r.name, r.class_name, r.initial_password || ''])]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="masarak-accounts.csv"');
    res.send(csv);
  } catch (err) { next(err); }
});

/* ============================ الحصص المباشرة ============================ */

const OPEN_BEFORE_MIN = 10;   // زرار «ادخل الحصة» بيفتح قبل الميعاد بـ10 دقايق

function sessionState(row, now) {
  const start = new Date(row.starts_at).getTime();
  const openAt = start - OPEN_BEFORE_MIN * 60000;
  const closeAt = start + Number(row.duration_min || 60) * 60000;
  const t = now || Date.now();
  if (t < openAt) return 'soon';
  if (t <= closeAt) return 'open';
  return 'ended';
}

/* الحصة الشغالة دلوقتي أو الجاية — لكارت الرئيسية (طالب ومعلم) */
async function currentSessionFor(classId) {
  const rows = await db.all(
    `SELECT s.*, c.name AS class_name FROM public.live_sessions s
       LEFT JOIN classes c ON c.id = s.class_id
      WHERE ($1::int IS NULL AND TRUE OR s.class_id IS NULL OR s.class_id = $1)
        AND s.starts_at + (s.duration_min * interval '1 minute') >= now() - interval '1 minute'
      ORDER BY s.starts_at ASC LIMIT 5`,
    [classId || null]
  );
  if (!rows.length) return null;
  const now = Date.now();
  const live = rows.find((r) => sessionState(r, now) === 'open');
  const pick = live || rows[0];
  const when = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(pick.starts_at));
  return {
    ...pick,
    state: sessionState(pick, now),
    when,
    openAt: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit' })
      .format(new Date(new Date(pick.starts_at).getTime() - OPEN_BEFORE_MIN * 60000)),
  };
}

app.get('/admin/sessions', teacherOnly, async (req, res, next) => {
  try {
    const editId = Number(req.query.edit) || null;
    const rows = await db.all(
      `SELECT s.*, c.name AS class_name FROM public.live_sessions s
         LEFT JOIN classes c ON c.id = s.class_id
        ORDER BY s.starts_at DESC`
    );
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const now = Date.now();
    const sessions = rows.map((r) => ({
      ...r,
      state: sessionState(r, now),
      whenDate: new Intl.DateTimeFormat('en-CA', { timeZone: U.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(r.starts_at)),
      whenTime: new Intl.DateTimeFormat('en-GB', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(r.starts_at)),
    }));
    const edit = editId ? sessions.find((x) => x.id === editId) || null : null;
    res.setHeader('Cache-Control', 'private, no-store');
    res.render('admin/sessions', { title: 'الحصص المباشرة', sessions, classes, edit, openBefore: OPEN_BEFORE_MIN });
  } catch (err) { next(err); }
});

app.post('/admin/sessions', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const back = '/admin/sessions';
    const title = String(req.body.title || '').trim();
    const classId = Number(req.body.class_id) || null;
    const date = String(req.body.date || '').trim();
    const time = String(req.body.time || '').trim();
    const duration = Math.max(5, Math.min(600, Number(req.body.duration_min) || 60));
    const joinUrl = String(req.body.join_url || '').trim();
    const note = String(req.body.note || '').trim();
    if (!title || !date || !time) {
      return res.redirect(back + '?err=' + encodeURIComponent('العنوان والتاريخ والوقت مطلوبين.'));
    }
    if (!/^https:\/\/[^\s]+$/i.test(joinUrl)) {
      return res.redirect(back + '?err=' + encodeURIComponent('لينك الميتنج لازم يبدأ بـ https:// — مثال: https://meet.google.com/abc-defg-hij'));
    }
    const startsAt = `${date} ${time}:00`;
    const id = Number(req.body.id) || null;
    if (id) {
      await db.query(
        `UPDATE public.live_sessions
            SET title=$1, class_id=$2, starts_at=($3::timestamp AT TIME ZONE $4), duration_min=$5, join_url=$6, note=$7
          WHERE id=$8`,
        [title, classId, startsAt, U.TZ, duration, joinUrl, note, id]
      );
    } else {
      const sessionRow = await db.one(
        `INSERT INTO public.live_sessions (title, class_id, starts_at, duration_min, join_url, note)
         VALUES ($1,$2,($3::timestamp AT TIME ZONE $4),$5,$6,$7) RETURNING id`,
        [title, classId, startsAt, U.TZ, duration, joinUrl, note]
      );
      await notify.notifyClass(classId, {
        kind: 'session', title: 'حصة مباشرة: ' + title.slice(0, 100),
        body: date + ' · ' + time, link: '/sessions', dedupe: 'session:' + sessionRow.id,
      });
    }
    res.redirect(back + '?ok=' + encodeURIComponent(id ? 'اتعدلت الحصة.' : 'اتضافت الحصة.'));
  } catch (err) { next(err); }
});

app.post('/admin/sessions/:id/delete', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query('DELETE FROM public.live_sessions WHERE id = $1', [Number(req.params.id)]);
    res.redirect('/admin/sessions?ok=' + encodeURIComponent('اتمسحت الحصة.'));
  } catch (err) { next(err); }
});

app.get('/sessions', studentOnly, async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT s.*, c.name AS class_name FROM public.live_sessions s
         LEFT JOIN classes c ON c.id = s.class_id
        WHERE s.class_id IS NULL OR s.class_id = $1
        ORDER BY s.starts_at ASC`,
      [req.user.class_id || 0]
    );
    const now = Date.now();
    const sessions = rows.map((r) => {
      const state = sessionState(r, now);
      return {
        ...r,
        state,
        openAt: new Date(new Date(r.starts_at).getTime() - OPEN_BEFORE_MIN * 60000).toISOString(),
        whenDate: new Intl.DateTimeFormat('en-CA', { timeZone: U.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(r.starts_at)),
        whenTime: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(r.starts_at)),
        openTime: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(new Date(r.starts_at).getTime() - OPEN_BEFORE_MIN * 60000)),
      };
    });
    const live = sessions.filter((x) => x.state !== 'ended');
    const past = sessions.filter((x) => x.state === 'ended').reverse();
    res.setHeader('Cache-Control', 'private, no-store');
    res.render('student/sessions', { title: 'الحصص المباشرة', live, past, openBefore: OPEN_BEFORE_MIN });
  } catch (err) { next(err); }
});

/* ============================ الإشعارات ============================ */

app.get('/notifications', studentOnly, async (req, res, next) => {
  try {
    const items = await notify.listFor(req.user.id, 60);
    const now = Date.now();
    const when = (d) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      timeZone: U.TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(new Date(d));
    res.setHeader('Cache-Control', 'private, no-store');
    res.render('student/notifications', {
      title: 'الإشعارات',
      items: items.map((n) => ({ ...n, when: when(n.created_at), isNew: !n.read_at })),
      unread: items.filter((n) => !n.read_at).length,
    });
  } catch (err) { next(err); }
});

app.post('/notifications/:id/read', studentOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const row = await db.one(
      `UPDATE public.notifications SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND student_id = $2 RETURNING link`,
      [Number(req.params.id), req.user.id]
    );
    const link = row && row.link && row.link.startsWith('/') ? row.link : '/notifications';
    res.redirect(link);
  } catch (err) { next(err); }
});

app.post('/notifications/read-all', studentOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    await db.query(
      'UPDATE public.notifications SET read_at = now() WHERE student_id = $1 AND read_at IS NULL',
      [req.user.id]
    );
    res.redirect('/notifications?ok=' + encodeURIComponent('اتعلّم الكل كمقروء.'));
  } catch (err) { next(err); }
});

app.get('/admin/notifications', teacherOnly, async (req, res, next) => {
  try {
    const classes = await db.all('SELECT * FROM classes ORDER BY sort, id');
    const sent = await db.all(
      `SELECT kind, title, body, link, created_at, count(*)::int AS recipients, sum((read_at IS NOT NULL)::int)::int AS read_count
         FROM public.notifications
        WHERE kind = 'announce'
        GROUP BY kind, title, body, link, created_at
        ORDER BY created_at DESC LIMIT 12`
    );
    const when = (d) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      timeZone: U.TZ, dateStyle: 'short', timeStyle: 'short',
    }).format(new Date(d));
    res.setHeader('Cache-Control', 'private, no-store');
    res.render('admin/notifications', {
      title: 'الإشعارات', classes,
      sent: sent.map((r) => ({ ...r, when: when(r.created_at) })),
    });
  } catch (err) { next(err); }
});

app.post('/admin/notifications', teacherOnly, auth.checkCsrf, async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const body = String(req.body.body || '').trim();
    const classId = Number(req.body.class_id) || null;
    const link = String(req.body.link || '').trim();
    if (!title) return res.redirect('/admin/notifications?err=' + encodeURIComponent('عنوان الإشعار مطلوب.'));
    const n = await notify.notifyClass(classId, {
      kind: 'announce', title: title.slice(0, 160), body: body.slice(0, 400),
      link: link.startsWith('/') ? link : '', dedupe: '',
    });
    res.redirect('/admin/notifications?ok=' + encodeURIComponent(`اتبعت الإشعار لـ${n} طالب.`));
  } catch (err) { next(err); }
});

/* ============================ إحصائيات المعلم ============================ */

app.get('/admin/stats', teacherOnly, async (req, res, next) => {
  try {
    const data = await analytics.report(U.TZ);
    res.setHeader('Cache-Control', 'private, no-store');
    res.render('admin/stats', { title: 'الإحصائيات', ...data });
  } catch (err) { next(err); }
});

/* ============================ 404 و الأخطاء ============================ */

function errorPage(status, title, message) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — مسارك</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    font-family: "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif;
    background: radial-gradient(120% 90% at 85% 0%, #eaf3fc 0%, #f7fbff 45%, #eef5fb 100%);
    color: #12263d; }
  @media (prefers-color-scheme: dark) {
    body { background: radial-gradient(120% 90% at 85% 0%, #16283a 0%, #0b141d 55%, #0e1a26 100%); color: #e8eef6; }
    .card { background: rgb(255 255 255 / 0.06) !important; border-color: rgb(255 255 255 / 0.12) !important; }
    .btn { background: rgb(158 199 232 / 0.16) !important; color: #cfe4f7 !important; border-color: rgb(158 199 232 / 0.3) !important; }
    .code { color: rgb(158 199 232 / 0.6) !important; }
  }
  .card { max-width: 460px; width: 100%; padding: 26px 24px; border-radius: 22px; text-align: center;
    background: rgb(255 255 255 / 0.78); border: 1px solid rgb(255 255 255 / 0.6);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.7), 0 22px 44px -30px rgb(11 31 51 / 0.7);
    -webkit-backdrop-filter: blur(18px) saturate(180%); backdrop-filter: blur(18px) saturate(180%); }
  .code { font-size: 44px; font-weight: 700; letter-spacing: -0.03em; color: rgb(47 93 138 / 0.35); line-height: 1; margin: 0 0 6px; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0 0 18px; font-size: 13.5px; line-height: 1.9; color: inherit; opacity: 0.82; }
  .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 18px;
    border-radius: 13px; border: 1px solid rgb(47 93 138 / 0.25); background: #fff; color: #1b4b73;
    font-weight: 700; font-size: 13.5px; text-decoration: none; }
</style>
</head>
<body>
  <main class="card">
    <p class="code">${status}</p>
    <h1>${title}</h1>
    <p>${message}</p>
    <a class="btn" href="/">الرجوع للرئيسية</a>
  </main>
</body>
</html>`;
}

app.use((req, res) => {
  if (req.path.startsWith('/api/') || (req.get('accept') || '').includes('application/json')) {
    return res.status(404).json({ ok: false, error: 'الصفحة مش موجودة.' });
  }
  res.status(404).type('html').send(errorPage(404, 'الصفحة مش موجودة', 'يمكن اللينك قديم أو فيه غلطة في الحروف. جرّب ترجع للرئيسية وتكمل من هناك.'));
});

app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (req.path.startsWith('/api/') || (req.get('accept') || '').includes('application/json')) {
    return res.status(500).json({ ok: false, error: 'حصل خطأ في السيرفر.' });
  }
  res.status(500).type('html').send(errorPage(500, 'حصل خطأ في السيرفر', 'الخطأ وصلنا في اللوج. جرّب تحديث الصفحة، ولو اتكرر بلّغ المستر.'));
});

/* ============================ التشغيل ============================ */

async function prepareDatabase(attempts = 5) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await db.init();
      await seedIfEmpty();
      await subjects.ensureDefaults();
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
      try { await analytics.flush(); } catch (err) { console.error(err.message); }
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
