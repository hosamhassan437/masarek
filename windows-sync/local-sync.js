'use strict';
/**
 * مسارك — مزامنة تقدّم QUREO من جهاز المستر (ويندوز).
 *
 * ملف واحد، بـ Node المدمج بس (fetch + fs)، من غير أي مكتبات npm.
 *
 * الاستخدام:
 *   node local-sync.js                 مزامنة كل الطلبة اللي عندهم بيانات
 *   node local-sync.js import <file>   استيراد ملف CSV فيه كود مسارك + كود QUREO + كلمة السر
 *   node local-sync.js check           تجربة الاتصال بالسيرفر وبـ QUREO من غير ما تسجّل حاجة
 *
 * الإعدادات في masarak-sync.json جنب السكربت:
 *   { "serverUrl": "https://xxx.onrender.com", "token": "...", "delayMs": 1500, "maxStudents": 0 }
 *   maxStudents = 0 معناها الكل.
 */

const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const CONFIG_PATH = path.join(DIR, 'masarak-sync.json');
const LOG_PATH = path.join(DIR, 'sync-' + new Date().toISOString().slice(0, 10) + '.log');

const DEFAULT_PORTAL = 'https://me-portal.qureo.education';
const DEFAULT_API = 'https://me-tp.qureo.education';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function log(line) {
  const stamp = new Date().toLocaleString('en-GB', { hour12: false });
  const text = `[${stamp}] ${line}`;
  console.log(text);
  try { fs.appendFileSync(LOG_PATH, text + '\r\n', 'utf8'); } catch (err) { /* اللوج مش حرج */ }
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('مفيش ملف masarak-sync.json جنب السكربت. شغّل setup.bat أو انسخ masarak-sync.example.json باسم masarak-sync.json.');
    process.exit(2);
  }
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    console.error('masarak-sync.json مش مقروء: ' + err.message);
    process.exit(2);
  }
  if (!cfg.serverUrl || !cfg.token) {
    console.error('masarak-sync.json لازم يكون فيه serverUrl و token.');
    process.exit(2);
  }
  cfg.serverUrl = String(cfg.serverUrl).replace(/\/+$/, '');
  cfg.delayMs = Number(cfg.delayMs) || 1500;
  cfg.maxStudents = Number(cfg.maxStudents) || 0;
  cfg.qureoPortalUrl = cfg.qureoPortalUrl || DEFAULT_PORTAL;
  cfg.qureoApiUrl = cfg.qureoApiUrl || DEFAULT_API;
  return cfg;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function serverGet(cfg, pathAndQuery) {
  const res = await fetch(cfg.serverUrl + pathAndQuery, {
    headers: { 'x-sync-token': cfg.token, Accept: 'application/json' },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (err) { body = null; }
  if (!res.ok) throw new Error(`السيرفر رجّع ${res.status}: ${(body && body.error) || text.slice(0, 120)}`);
  return body;
}

async function serverPost(cfg, pathAndQuery, payload) {
  const res = await fetch(cfg.serverUrl + pathAndQuery, {
    method: 'POST',
    headers: { 'x-sync-token': cfg.token, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (err) { body = null; }
  if (!res.ok) throw new Error(`السيرفر رجّع ${res.status}: ${(body && body.error) || text.slice(0, 120)}`);
  return body;
}

/* ------------------------------ QUREO ------------------------------ */

function cookiesFrom(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function qureoLogin(cfg, studentId, password) {
  const portal = cfg.qureoPortalUrl;
  const res = await fetch(portal + '/oauth2/password-login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      Origin: portal,
      Referer: portal + '/login',
      'User-Agent': UA,
    },
    body: JSON.stringify({ student_id: String(studentId), password: String(password) }),
    redirect: 'manual',
  });
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('text/html')) throw new Error('geo_blocked: QUREO رجّع صفحة HTML بدل البيانات');
  if (res.status === 429) throw new Error('rate_limited: QUREO رجّع 429');
  if (res.status === 401) throw new Error('بيانات الدخول غلط عند QUREO');
  if (res.status >= 400) throw new Error(`الدخول اترفض (${res.status})`);
  const cookie = cookiesFrom(res);
  if (!cookie) throw new Error('الدخول نجح من غير كوكيز');
  return cookie;
}

async function qureoGet(cfg, cookie, pathAndQuery) {
  const res = await fetch(cfg.qureoApiUrl + pathAndQuery, {
    headers: {
      Accept: 'application/json, text/plain, */*',
      Cookie: cookie,
      Origin: cfg.qureoApiUrl,
      Referer: cfg.qureoApiUrl + '/',
      'User-Agent': UA,
    },
  });
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('text/html')) throw new Error('geo_blocked: QUREO رجّع صفحة HTML بدل البيانات');
  if (res.status === 429) throw new Error('rate_limited: QUREO رجّع 429');
  if (res.status === 401 || res.status === 403) throw new Error(`الجلسة اترفضت (${res.status})`);
  if (!res.ok) throw new Error(`رد غير متوقع ${res.status} من ${pathAndQuery}`);
  return res.json();
}

async function qureoProgress(cfg, studentId, password) {
  const cookie = await qureoLogin(cfg, studentId, password);
  const me = await qureoGet(cfg, cookie, '/api/study/students/me');
  const courseCode = me && me.course_code;
  if (!courseCode) throw new Error('مفيش course_code في بيانات الطالب');
  const course = await qureoGet(cfg, cookie, '/api/study/courses/' + encodeURIComponent(courseCode));
  const sectionId = course && course.basic_section && course.basic_section.id;
  if (!sectionId) throw new Error('مفيش section id للكورس');
  const section = await qureoGet(cfg, cookie, '/api/study/sections/' + sectionId);
  const chapters = await qureoGet(cfg, cookie, '/api/study/students/sections/' + sectionId + '/chapters');
  const diamond = await qureoGet(cfg, cookie, '/api/study/students/courses/' + encodeURIComponent(courseCode) + '/diamond');

  const total = Array.isArray(section.chapters) ? section.chapters.length : 0;
  const rows = Array.isArray(chapters) ? chapters : [];
  const done = rows.filter((c) => c && c.completed_at).length;
  let last = null;
  for (const c of rows) {
    const t = c && (c.completed_at || c.started_at);
    if (!t) continue;
    const d = new Date(t);
    if (!Number.isNaN(d.getTime()) && (!last || d > last)) last = d;
  }
  return {
    chapters_done: done,
    chapters_total: total,
    diamond: Number(diamond) || 0,
    diamond_total: total * 5,
    last_activity: last ? last.toISOString() : null,
  };
}

/* ------------------------------ الأوضاع ------------------------------ */

async function runSync(cfg) {
  log('بجيب قايمة الطلبة من السيرفر...');
  const data = await serverGet(cfg, '/api/qureo/credentials?token=' + encodeURIComponent(cfg.token));
  let items = (data && data.items) || [];
  if (cfg.maxStudents > 0) items = items.slice(0, cfg.maxStudents);
  log(`الطلبة اللي عندهم بيانات QUREO: ${items.length}`);
  if (!items.length) {
    log('مفيش حاجة تتزامن. اتأكد إن بيانات الدخول اتستوردت على السيرفر.');
    return 0;
  }

  const runId = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
  let ok = 0;
  let failed = 0;
  let stopped = '';
  for (let i = 0; i < items.length; i += 1) {
    const s = items[i];
    const label = `[${i + 1}/${items.length}] ${s.code}`;
    let result;
    try {
      const p = await qureoProgress(cfg, s.qureo_username, s.qureo_password);
      result = Object.assign({ code: s.code, ok: true, error: null }, p);
      ok += 1;
      log(`${label} · ${p.chapters_done}/${p.chapters_total} فصل · ${p.diamond}/${p.diamond_total} ألماسة`);
    } catch (err) {
      result = { code: s.code, ok: false, error: String(err.message || err) };
      failed += 1;
      log(`${label} · فشل: ${result.error}`);
    }
    try {
      await serverPost(cfg, '/api/qureo/results?token=' + encodeURIComponent(cfg.token), { runId: runId, results: [result] });
    } catch (err) {
      log(`${label} · مش قادر أبعت النتيجة للسيرفر: ${err.message}`);
    }
    const fatal = !result.ok && /rate_limited|geo_blocked|429|الجلسة اترفضت/.test(result.error || '');
    if (fatal) {
      stopped = result.error;
      log('وقفت المزامنة فورًا: ' + stopped);
      break;
    }
    if (i < items.length - 1) await sleep(cfg.delayMs);
  }

  log(`خلصت: نجح ${ok} · فشل ${failed}${stopped ? ' · اتوقفت بسبب: ' + stopped : ''}`);
  return failed ? 1 : 0;
}

async function runImport(cfg, file) {
  const full = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  if (!fs.existsSync(full)) {
    console.error('الملف مش موجود: ' + full);
    return 2;
  }
  const csvText = fs.readFileSync(full, 'utf8');
  log('برفع بيانات الدخول للسيرفر (بتتخزن مشفّرة)...');
  const out = await serverPost(cfg, '/api/qureo/credentials?token=' + encodeURIComponent(cfg.token), { csv: csvText });
  log(`اتحفظ ${out.saved} · مش موجود في المنصة ${out.unknown_count} · من إجمالي ${out.total_items}`);
  if (out.unknown_count) log('أكواد مش موجودة: ' + (out.unknown || []).join(', '));
  return 0;
}

async function runCheck(cfg) {
  const data = await serverGet(cfg, '/api/qureo/credentials?token=' + encodeURIComponent(cfg.token));
  log(`السيرفر شغال · عدد الطلبة اللي عندهم بيانات: ${(data && data.count) || 0}`);
  if (data && data.items && data.items.length) {
    const first = data.items[0];
    log(`بجرّب حساب واحد (${first.code}) على QUREO...`);
    try {
      const p = await qureoProgress(cfg, first.qureo_username, first.qureo_password);
      log(`تمام: ${p.chapters_done}/${p.chapters_total} فصل · ${p.diamond} ألماسة`);
      return 0;
    } catch (err) {
      log('فشل الاتصال بـ QUREO: ' + err.message);
      return 1;
    }
  }
  return 0;
}

(async () => {
  const cfg = loadConfig();
  const mode = (process.argv[2] || '').toLowerCase();
  let code = 0;
  try {
    if (mode === 'import') code = await runImport(cfg, process.argv[3] || '');
    else if (mode === 'check') code = await runCheck(cfg);
    else code = await runSync(cfg);
  } catch (err) {
    log('خطأ: ' + (err.message || err));
    code = 1;
  }
  log('اللوج محفوظ في: ' + LOG_PATH);
  process.exit(code);
})();
