'use strict';
const fs = require('fs');
const path = require('path');

/**
 * طبقة قاعدة البيانات.
 * - في النشر: Postgres عبر DATABASE_URL (Neon أو أي Postgres).
 * - محليًا بدون DATABASE_URL: PGlite (Postgres نفسه مترجم لـ WASM) عشان التشغيل يكون بنفس SQL.
 * كل الاستعلامات parameterized، ومفيش أي SQL مبني من نص المستخدم.
 */

let impl = null; // { query(sql, params), exec(sql), end() }

function pickUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

// باراميترات الرابط اللي pg بيفهمها فعلًا. أي باراميتر تاني (زي channel_binding
// اللي Neon بيحطه في الرابط) pg بيقراه جزء من اسم القاعدة وبيفشل الاتصال.
const PG_URL_PARAMS = new Set([
  'application_name', 'fallback_application_name', 'connect_timeout',
  'keepalives', 'keepalives_idle', 'options', 'statement_timeout', 'target_session_attrs',
]);

function cleanConnectionString(raw) {
  const [base, query = ''] = String(raw).split('?');
  const kept = query
    .split('&')
    .filter(Boolean)
    .filter((pair) => PG_URL_PARAMS.has(pair.split('=')[0]));
  return kept.length ? `${base}?${kept.join('&')}` : base;
}

async function createPg(url) {
  const pg = require('pg');
  const { Pool } = pg;
  // مهم: التاريخ (DATE) يفضل نص 'YYYY-MM-DD' زي ما هو في القاعدة.
  // من غير كده pg بيرجعه Date بالتوقيت المحلي، وتحويله ISO بيرجع يوم لفوق/لتحت.
  pg.types.setTypeParser(1082, (value) => value);
  const needsSsl = process.env.DATABASE_SSL === 'true' || /sslmode=require/.test(url);
  const connectionString = cleanConnectionString(url);
  const pool = new Pool({
    connectionString,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    max: Number(process.env.PG_POOL_MAX || 5),
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (err) => console.error('[db] pool error', err.message));
  // Neon pooler ساعات بيفتح الجلسة من غير search_path، وده بيخلي أي استعلام
  // بجدول غير مؤهل يفشل بـ relation does not exist. نثبّتها على public لكل اتصال.
  pool.on('connect', (client) => {
    client.query("SET search_path TO public").catch((err) => {
      console.error('[db] تعذّر ضبط search_path:', err.message);
    });
  });
  return {
    driver: 'postgres',
    pool,
    async query(sql, params) { return pool.query(sql, params || []); },
    async exec(sql) { return pool.query(sql); },
    async end() { await pool.end(); },
  };
}

async function createPglite() {
  const { PGlite } = require('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || path.join(__dirname, '..', 'data', 'pglite');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const db = await PGlite.create(dir);
  return {
    driver: 'pglite (local)',
    async query(sql, params) { return db.query(sql, params || []); },
    async exec(sql) { return db.exec(sql); },
    async end() { await db.close(); },
  };
}

async function init() {
  if (impl) return impl;
  const url = pickUrl();
  if (url) {
    impl = await createPg(url);
  } else {
    impl = await createPglite();
    if (process.env.NODE_ENV === 'production') {
      console.warn('[db] تحذير: مفيش DATABASE_URL — بشتغل على قاعدة محلية مؤقتة. البيانات هتضيع مع إعادة التشغيل.');
    }
  }
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  try {
    await impl.exec(schema);
  } catch (err) {
    // من غير كده الاتصال بيفضل متخزن نص-متظبط وكل الطلبات بعدها بتفشل بأخطاء غامضة
    impl = null;
    console.error('[db] تعذّر تجهيز المخطط:', err.message);
    throw err;
  }
  return impl;
}

async function query(sql, params) {
  const db = await init();
  try {
    return await db.query(sql, params);
  } catch (err) {
    if (process.env.DEBUG_SQL) {
      console.error('[sql]', String(sql).replace(/\s+/g, ' ').trim(), '[params]', params);
    }
    throw err;
  }
}
async function one(sql, params) { const r = await query(sql, params); return r.rows[0] || null; }
async function all(sql, params) { const r = await query(sql, params); return r.rows; }
async function exec(sql) { const db = await init(); return db.exec(sql); }

/** معاملة (transaction): كل حاجة جواها تنجح مع بعض أو تترجع كلها. */
async function begin() {
  const d = await init();
  if (d.pool) {
    const client = await d.pool.connect();
    await client.query('BEGIN');
    return {
      query: (sql, params) => client.query(sql, params || []),
      async commit() { try { await client.query('COMMIT'); } finally { client.release(); } },
      async rollback() { try { await client.query('ROLLBACK'); } finally { client.release(); } },
    };
  }
  await d.exec('BEGIN');
  return {
    query: (sql, params) => d.query(sql, params || []),
    commit: () => d.exec('COMMIT'),
    rollback: () => d.exec('ROLLBACK'),
  };
}

async function end() { if (impl) await impl.end(); }

module.exports = { init, query, one, all, exec, begin, end, driver: () => (impl ? impl.driver : 'none') };
