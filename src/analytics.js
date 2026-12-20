'use strict';
const db = require('./db');

/**
 * إحصائيات الاستخدام الحقيقية: تسجيل الدخول وزيارات الصفحات.
 *
 * المبدأ: الصفحة ما تستناش قاعدة البيانات. كل حدث بيتحط في طابور في الذاكرة
 * وبعدين بيتكتب كدفعة واحدة كل 5 ثواني (أو لما الطابور يكبر). لو الكتابة فشلت،
 * الحدث بيتشال ومحدش بيتأثر — الإحصائيات مش أهم من إن الموقع يفتح.
 *
 * الأقدم من 90 يوم بيتمسح تلقائيًا (KEEP_DAYS) عشان الجدول ما يكبرش بلا داعي.
 */

const KEEP_DAYS = Math.max(7, Number(process.env.ANALYTICS_KEEP_DAYS || 90));
const FLUSH_MS = 5000;
const FLUSH_AT = 40;      // لو الطابور وصل للرقم ده بنكتب فورًا
const MAX_BUFFER = 600;   // حماية للذاكرة لو القاعدة واقعة

let buffer = [];
let timer = null;
let writing = false;
let lastPurge = 0;
let warned = false;

/* أسماء الصفحات بالعربي — أي مسار مش هنا بيظهر زي ما هو */
const PAGE_LABELS = {
  '/': 'الرئيسية',
  '/curriculum': 'المنهج',
  '/books': 'الكتب',
  '/books/:id/file': 'تحميل كتاب',
  '/lessons': 'الدروس والفيديوهات',
  '/lessons/:id/file': 'تحميل ملف درس',
  '/dates': 'المواعيد',
  '/exams': 'الامتحانات',
  '/qureo': 'QUREO',
  '/progress': 'التقدم',
  '/certificate': 'شهادتي',
  '/certificate/image': 'صورة الشهادة',
  '/certificate/download': 'تحميل الشهادة',
  '/finance': 'الثقافة المالية',
  '/password': 'تغيير كلمة السر',
  '/admin': 'لوحة المعلم',
  '/admin/stats': 'الإحصائيات',
  '/admin/students': 'الطلاب',
  '/admin/students/:id': 'ملف طالب',
  '/admin/progress': 'تقدم الطلاب',
  '/admin/exams': 'الامتحانات (معلم)',
  '/admin/exams/:id/grades': 'رصد الدرجات',
  '/admin/dates': 'المواعيد (معلم)',
  '/admin/courses': 'المنهج (معلم)',
  '/admin/books': 'الكتب (معلم)',
  '/admin/lessons': 'الدروس (معلم)',
  '/admin/accounts': 'كشف الحسابات',
  '/admin/students/names': 'تحديث الأسماء',
};

/** المسار من غير query، والأرقام بتتحول لـ :id عشان تتجمع في سطر واحد */
function normalizePath(raw) {
  let p = String(raw || '/').split('?')[0].split('#')[0];
  if (!p.startsWith('/')) p = '/' + p;
  p = p.replace(/\/+$/, '');
  if (!p) p = '/';
  p = p.replace(/\/\d+(?=\/|$)/g, '/:id');
  return p.slice(0, 120);
}

function labelFor(path) {
  return PAGE_LABELS[path] || path;
}

function schedule() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flush(); }, FLUSH_MS);
  if (timer.unref) timer.unref();
}

/** سجّل حدث. مش بيرمي أي خطأ ومش بيستنى حاجة. */
function record(kind, data) {
  try {
    if (kind !== 'login' && kind !== 'page_view') return;
    if (buffer.length >= MAX_BUFFER) buffer.shift();
    buffer.push({
      kind,
      userId: (data && data.userId) || null,
      path: normalizePath((data && data.path) || '/'),
      status: Number((data && data.status) || 0) || 0,
    });
    if (buffer.length >= FLUSH_AT) { clearTimeout(timer); timer = null; flush(); }
    else schedule();
  } catch (err) {
    /* الإحصائيات عمرها ما توقف طلب */
  }
}

async function insertRows(rows) {
  const values = [];
  const params = [];
  rows.forEach((row, i) => {
    const b = i * 4;
    values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4})`);
    params.push(row.kind, row.userId, row.path, row.status);
  });
  await db.query(
    `INSERT INTO public.analytics_events (kind, user_id, path, status) VALUES ${values.join(', ')}`,
    params
  );
}

/** مسح الأقدم من KEEP_DAYS يوم — مرة كل 6 ساعات بالكتير */
async function purgeOld() {
  if (Date.now() - lastPurge < 6 * 3600 * 1000) return;
  lastPurge = Date.now();
  await db.query(
    `DELETE FROM public.analytics_events WHERE created_at < now() - ($1 || ' days')::interval`,
    [String(KEEP_DAYS)]
  );
}

/** كتابة الطابور كله دفعة واحدة. آمن يتنادى أكتر من مرة. */
async function flush() {
  if (writing || !buffer.length) return;
  writing = true;
  const batch = buffer;
  buffer = [];
  try {
    await insertRows(batch);
    await purgeOld();
  } catch (err) {
    if (!warned) {
      warned = true;
      console.error('[analytics] تعذّر تسجيل أحداث الاستخدام:', err.message);
    }
  } finally {
    writing = false;
    if (buffer.length) schedule();
  }
}

/** ميدلوير: بيسجّل زيارة الصفحة بعد ما الرد يخلص (GET بس، وصفحات HTML بس) */
function trackPageView(req, res, next) {
  res.on('finish', () => {
    try {
      if (req.method !== 'GET') return;
      if (!req.user || !req.user.id) return;
      const type = String(res.getHeader('content-type') || '');
      if (!type.includes('text/html')) return;
      record('page_view', {
        userId: req.user.id,
        path: req.originalUrl || req.url,
        status: res.statusCode,
      });
    } catch (err) { /* تجاهل */ }
  });
  next();
}

/* ------------------------------- التقارير ------------------------------- */

const DAY_MS = 86400000;

/** أول يوم من النافذة بتوقيت القاهرة، كـ timestamptz (بيتحسب في القاعدة) */
const DAY0 = `(SELECT date_trunc('day', now() AT TIME ZONE $1::text) AT TIME ZONE $1::text)`;

async function report(tz) {
  const zone = String(tz || 'Africa/Cairo');
  const [summary, daily, pages, students, counts, logins] = await Promise.all([
    db.one(
      `WITH b AS (SELECT ${DAY0} AS d0)
       SELECT
         count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'login' AND u.role = 'student' AND a.created_at >= b.d0)::int AS students_today,
         count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'login' AND u.role = 'student' AND a.created_at >= b.d0 - interval '6 days')::int AS students_7,
         count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'login' AND u.role = 'student' AND a.created_at >= b.d0 - interval '29 days')::int AS students_30,
         count(*) FILTER (WHERE a.kind = 'login' AND u.role = 'student')::int AS logins_all,
         count(*) FILTER (WHERE a.kind = 'page_view' AND a.created_at >= b.d0)::int AS views_today,
         count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'page_view' AND u.role = 'student' AND a.created_at >= b.d0)::int AS active_today,
         count(*)::int AS events_all,
         min(a.created_at) AS first_at
       FROM public.analytics_events a
       JOIN public.users u ON u.id = a.user_id AND u.deleted_at IS NULL
       CROSS JOIN b`,
      [zone]
    ),
    db.all(
      `WITH b AS (SELECT ${DAY0} AS d0)
       SELECT to_char((a.created_at AT TIME ZONE $1::text)::date, 'YYYY-MM-DD') AS day,
              count(*)::int AS views,
              count(DISTINCT a.user_id) FILTER (WHERE u.role = 'student')::int AS students
         FROM public.analytics_events a
         JOIN public.users u ON u.id = a.user_id AND u.deleted_at IS NULL
         CROSS JOIN b
        WHERE a.kind = 'page_view' AND a.created_at >= b.d0 - interval '13 days'
        GROUP BY 1 ORDER BY 1`,
      [zone]
    ),
    db.all(
      `SELECT path, count(*)::int AS views, count(DISTINCT user_id)::int AS students
         FROM public.analytics_events
        WHERE kind = 'page_view' AND created_at >= ${DAY0} - interval '29 days'
        GROUP BY path ORDER BY views DESC, path ASC LIMIT 8`,
      [zone]
    ),
    db.all(
      `SELECT u.id, u.name, u.code, c.name AS class_name,
              count(*)::int AS views, max(a.created_at) AS last_at
         FROM public.analytics_events a
         JOIN public.users u ON u.id = a.user_id AND u.deleted_at IS NULL
         LEFT JOIN public.classes c ON c.id = u.class_id
        WHERE a.kind = 'page_view' AND u.role = 'student'
          AND a.created_at >= ${DAY0} - interval '6 days'
        GROUP BY u.id, u.name, u.code, c.name
        ORDER BY views DESC, last_at DESC LIMIT 8`,
      [zone]
    ),
    db.one(
      `SELECT (SELECT count(*)::int FROM public.lessons WHERE published) AS lessons,
              (SELECT count(*)::int FROM public.lessons) AS lessons_all,
              (SELECT count(*)::int FROM public.books) AS books,
              (SELECT count(*)::int FROM public.exams) AS exams,
              (SELECT count(*)::int FROM public.users WHERE role = 'student' AND active AND deleted_at IS NULL) AS students`
    ),
    db.all(
      `SELECT a.created_at, u.name, u.code, u.role, c.name AS class_name
         FROM public.analytics_events a
         JOIN public.users u ON u.id = a.user_id AND u.deleted_at IS NULL
         LEFT JOIN public.classes c ON c.id = u.class_id
        WHERE a.kind = 'login'
        ORDER BY a.created_at DESC LIMIT 10`
    ),
  ]);

  // سلسلة الأيام: بنكمّل الأيام الفاضية بأصفار عشان الرسم يبان صح
  const byDay = new Map(daily.map((r) => [String(r.day), r]));
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const todayDate = new Date(`${today}T12:00:00Z`);
  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(todayDate.getTime() - i * DAY_MS);
    const key = d.toISOString().slice(0, 10);
    const row = byDay.get(key);
    days.push({
      day: key,
      label: String(Number(key.slice(8, 10))),
      weekday: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short', timeZone: 'UTC' }).format(d),
      full: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d),
      views: row ? row.views : 0,
      students: row ? row.students : 0,
      isToday: key === today,
    });
  }
  const max = days.reduce((m, d) => Math.max(m, d.views), 0);
  days.forEach((d) => {
    // أقصى ارتفاع 82% عشان رقم الزيارات فوق العمود يبان
    d.pct = max ? Math.max(3, Math.round((d.views / max) * 82)) : 0;
  });

  // وقت مقروء بتوقيت القاهرة + «النهاردة / أمس»
  const timeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: zone });
  const dtFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone });
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : dayFmt.format(d); };
  const yesterday = new Date(todayDate.getTime() - DAY_MS).toISOString().slice(0, 10);
  const whenOf = (v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    const key = dayOf(d);
    if (key === today) return 'النهاردة ' + timeFmt.format(d);
    if (key === yesterday) return 'أمس ' + timeFmt.format(d);
    return dtFmt.format(d);
  };

  return {
    summary: summary || {},
    days,
    maxViews: max,
    weekViews: days.slice(7).reduce((s, d) => s + d.views, 0),
    topPages: pages.map((r) => ({ ...r, label: labelFor(r.path) })),
    topStudents: students.map((r) => ({ ...r, lastWhen: whenOf(r.last_at) })),
    counts: counts || {},
    recentLogins: logins.map((r) => ({ ...r, when: whenOf(r.created_at) })),
  };
}

module.exports = { record, trackPageView, flush, report, normalizePath, labelFor, KEEP_DAYS };
