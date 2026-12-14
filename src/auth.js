'use strict';
const crypto = require('crypto');
const db = require('./db');

const COOKIE = 'masarek_sid';
const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

/* ---------------- كلمات السر ---------------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltHex, hashHex] = String(stored || '').split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** كلمة سر أولية سهلة الكتابة للتلاميذ: من غير حروف متشابهة (0/o, 1/l/i). */
function randomPassword(len = 8) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/* ---------------- الجلسات ---------------- */

function secret() {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (!global.__masarekDevSecret) {
    global.__masarekDevSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[auth] تحذير: SESSION_SECRET مش متظبط — باستخدام سر مؤقت (كل الجلسات هتخرج مع إعادة التشغيل).');
  }
  return global.__masarekDevSecret;
}

const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function cookieOptions() {
  const secure = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), userId]
  );
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  return token;
}

function csrfFor(sid) {
  return crypto.createHmac('sha256', secret()).update(String(sid)).digest('base64url').slice(0, 32);
}

/* ---------------- Middleware ---------------- */

async function attachUser(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE];
    req.user = null;
    req.sid = null;
    if (token) {
      const sid = sha256(token);
      const row = await db.one(
        `SELECT u.id, u.code, u.name, u.role, u.class_id, u.must_change_password, c.name AS class_name
           FROM sessions s JOIN users u ON u.id = s.user_id
           LEFT JOIN classes c ON c.id = u.class_id
          WHERE s.id = $1 AND s.expires_at > now() AND u.active`,
        [sid]
      );
      if (row) {
        req.user = row;
        req.sid = sid;
      }
    }
    res.locals.user = req.user;
    res.locals.csrf = req.sid ? csrfFor(req.sid) : '';
    res.locals.appName = process.env.APP_NAME || 'مسارك';
    res.locals.theme = process.env.THEME || 'blue';
    next();
  } catch (err) {
    next(err);
  }
}

function checkCsrf(req, res, next) {
  const sent = req.body && req.body._csrf;
  if (!req.sid || !sent || sent !== csrfFor(req.sid)) {
    return res.status(403).send('الطلب انتهت صلاحيته. حدّث الصفحة وجرّب تاني.');
  }
  return next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (req.user.role !== role) return res.status(403).send('الصفحة دي مش متاحة لحسابك.');
    if (req.user.must_change_password && req.path !== '/password') return res.redirect('/password');
    return next();
  };
}

async function destroySession(sid) {
  if (sid) await db.query('DELETE FROM sessions WHERE id = $1', [sid]);
}

/* ---------------- حماية بسيطة من محاولات الدخول ---------------- */
const attempts = new Map();
function tooManyAttempts(key) {
  const rec = attempts.get(key);
  if (!rec) return false;
  if (Date.now() > rec.reset) { attempts.delete(key); return false; }
  return rec.count >= 8;
}
function noteFailure(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || now > rec.reset) attempts.set(key, { count: 1, reset: now + 10 * 60 * 1000 });
  else rec.count += 1;
}
function clearFailures(key) { attempts.delete(key); }

module.exports = {
  COOKIE, cookieOptions, hashPassword, verifyPassword, randomPassword, createSession,
  destroySession, attachUser, checkCsrf, requireRole, csrfFor, parseCookies, sha256,
  tooManyAttempts, noteFailure, clearFailures,
};
