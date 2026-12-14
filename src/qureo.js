'use strict';
const secrets = require('./secrets');

/**
 * عميل QUREO لسحب تقدّم الطالب من حسابه هو.
 *
 * الطريقة اللي الموقع نفسه بيستخدمها (اتأكدت منها من المتصفح):
 *   POST {PORTAL}/oauth2/password-login   {student_id, password}  → كوكيز الجلسة
 *   GET  {API}/api/study/students/me                        → course_code
 *   GET  {API}/api/study/courses/{course}                   → basic_section.id
 *   GET  {API}/api/study/sections/{section}                 → كل الفصول (العدد الكلي)
 *   GET  {API}/api/study/students/sections/{section}/chapters → تقدّم الطالب فصل بفصل
 *   GET  {API}/api/study/students/courses/{course}/diamond  → إجمالي الألماس
 *
 * ملاحظة مهمة: QUREO بتحجب الدول اللي مش مسموح لها (CloudFront بيرجّع صفحة HTML
 * بدل JSON). عشان كده أي رد HTML بيتحوّل لخطأ geo_blocked واضح بدل ما نتوه.
 */

const PORTAL = () => process.env.QUREO_PORTAL_URL || 'https://me-portal.qureo.education';
const API = () => process.env.QUREO_API_URL || 'https://me-tp.qureo.education';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class QureoError extends Error {
  constructor(kind, message, extra) {
    super(message);
    this.name = 'QureoError';
    this.kind = kind; // credentials | geo_blocked | rate_limited | challenge | network | shape | no_key
    Object.assign(this, extra || {});
  }
}

function cookieHeader(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function readJson(res, path) {
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('text/html')) {
    throw new QureoError('geo_blocked', 'QUREO رجّع صفحة HTML بدل البيانات (غالبًا البلد محجوب).', { path, status: res.status });
  }
  const text = await res.text();
  if (res.status === 429) throw new QureoError('rate_limited', 'QUREO رجّع 429 (طلبات كتير).', { path });
  if (res.status === 401 || res.status === 403) {
    throw new QureoError('challenge', 'الجلسة اترفضت (401/403).', { path, status: res.status });
  }
  if (!res.ok) throw new QureoError('network', `رد غير متوقع ${res.status} من ${path}.`, { path, status: res.status });
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new QureoError('shape', `رد مش JSON من ${path}.`, { path });
  }
}

/** بيدخل بحساب الطالب ويرجّع كوكيز الجلسة. */
async function login(studentId, password) {
  let res;
  try {
    res = await fetch(PORTAL() + '/oauth2/password-login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Origin: PORTAL(),
        Referer: PORTAL() + '/login',
        'User-Agent': UA,
      },
      body: JSON.stringify({ student_id: String(studentId), password: String(password) }),
      redirect: 'manual',
    });
  } catch (err) {
    throw new QureoError('network', 'تعذّر الوصول لـ QUREO من السيرفر: ' + err.message);
  }
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('text/html')) {
    throw new QureoError('geo_blocked', 'QUREO رجّع صفحة HTML بدل تسجيل الدخول (البلد محجوب من السيرفر ده).', { status: res.status });
  }
  if (res.status === 429) throw new QureoError('rate_limited', 'QUREO رجّع 429 وقت الدخول.');
  if (res.status === 401) throw new QureoError('credentials', 'كود أو كلمة سر QUREO غلط.');
  if (res.status >= 400) {
    let detail = '';
    try { detail = (await res.json()).error || ''; } catch (err) { detail = ''; }
    throw new QureoError('challenge', `الدخول اترفض (${res.status}) ${detail}`.trim(), { status: res.status });
  }
  const cookie = cookieHeader(res);
  if (!cookie) throw new QureoError('challenge', 'الدخول نجح من غير كوكيز جلسة.');
  return cookie;
}

async function apiGet(cookie, path) {
  let res;
  try {
    res = await fetch(API() + path, {
      headers: {
        Accept: 'application/json, text/plain, */*',
        Cookie: cookie,
        Origin: API(),
        Referer: API() + '/',
        'User-Agent': UA,
      },
    });
  } catch (err) {
    throw new QureoError('network', 'تعذّر الوصول لـ API QUREO: ' + err.message, { path });
  }
  return readJson(res, path);
}

/** كل أرقام الطالب من QUREO. */
async function fetchProgress(cookie) {
  const me = await apiGet(cookie, '/api/study/students/me');
  const courseCode = me && me.course_code;
  if (!courseCode) throw new QureoError('shape', 'مفيش course_code في بيانات الطالب.');
  const course = await apiGet(cookie, '/api/study/courses/' + encodeURIComponent(courseCode));
  const sectionId = course && course.basic_section && course.basic_section.id;
  if (!sectionId) throw new QureoError('shape', 'مفيش section id للكورس.');
  const section = await apiGet(cookie, '/api/study/sections/' + sectionId);
  const studentChapters = await apiGet(cookie, '/api/study/students/sections/' + sectionId + '/chapters');
  const diamonds = await apiGet(cookie, '/api/study/students/courses/' + encodeURIComponent(courseCode) + '/diamond');

  const chaptersTotal = Array.isArray(section.chapters) ? section.chapters.length : 0;
  const rows = Array.isArray(studentChapters) ? studentChapters : [];
  const done = rows.filter((c) => c && c.completed_at).length;
  const earned = rows.reduce((sum, c) => sum + (Number(c && c.diamond) || 0), 0);
  let last = null;
  for (const c of rows) {
    const t = c && (c.completed_at || c.started_at);
    if (!t) continue;
    const d = new Date(t);
    if (!Number.isNaN(d.getTime()) && (!last || d > last)) last = d;
  }
  const diamondsTotal = chaptersTotal * 5;
  const status = chaptersTotal && done >= chaptersTotal ? 'مكتمل' : done > 0 ? 'جارٍ' : 'لم يبدأ';
  return {
    courseCode,
    sectionId,
    chaptersDone: done,
    chaptersTotal,
    diamonds: Number(diamonds) || earned,
    diamondsTotal,
    lastActivity: last,
    status,
  };
}

/** طالب واحد: دخول + قراءة. */
async function syncOne(student) {
  if (!student.qureo_username) throw new QureoError('no_credentials', 'مفيش كود QUREO محفوظ للطالب.');
  if (!student.qureo_password_enc) throw new QureoError('no_credentials', 'مفيش كلمة سر QUREO محفوظة للطالب.');
  if (!secrets.hasKey()) throw new QureoError('no_key', 'QUREO_ENC_KEY مش متظبط على السيرفر.');
  const password = secrets.decrypt(student.qureo_password_enc);
  const cookie = await login(student.qureo_username, password);
  return fetchProgress(cookie);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * مزامنة متتابعة (مش متوازية) بعدد محدود وتأخير بين الطلبة،
 * وبتقف فورًا لو QUREO رجّع 429 أو تحدي.
 */
async function syncMany(students, options) {
  const opts = Object.assign({ delayMs: 1500, limit: 3, onResult: null }, options || {});
  const list = students.slice(0, Math.max(0, opts.limit));
  const results = [];
  let stopped = '';
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    try {
      const data = await syncOne(s);
      const row = { code: s.code, name: s.name, ok: true, data };
      results.push(row);
      if (opts.onResult) await opts.onResult(row);
    } catch (err) {
      const row = {
        code: s.code,
        name: s.name,
        ok: false,
        kind: err.kind || 'unknown',
        error: err.message,
      };
      results.push(row);
      if (opts.onResult) await opts.onResult(row);
      if (err.kind === 'rate_limited' || err.kind === 'challenge' || err.kind === 'geo_blocked') {
        stopped = `${err.kind}: ${err.message}`;
        break;
      }
    }
    if (i < list.length - 1) await sleep(opts.delayMs);
  }
  return { results, stopped };
}

module.exports = { QureoError, login, fetchProgress, syncOne, syncMany, PORTAL, API };
