'use strict';
const zlib = require('zlib');
const db = require('./db');

/**
 * نسخة احتياطية دورية من قاعدة البيانات.
 *
 * ليه كده: خطة Render المجانية مالهاش قرص دائم، والريبو عام، فمينفعش نحط
 * نسخة فيها بيانات الطلبة في أي مكان من الاتنين. الحل: نعمل تفريغ SQL كامل
 * ونرفعه في ريبو خاص منفصل (BACKUP_GH_REPO) بمحدودية صلاحية.
 *
 * - التفريغ: SQL نصي فيه INSERT لكل صف، وبنعمله gzip.
 * - الاسترجاع: قاعدة فاضية → db/schema.sql → gunzip -c dump.sql.gz | psql
 * - التوقيت: أي أول زيارة بعد مرور BACKUP_EVERY_HOURS (الافتراضي 20 ساعة)،
 *   لأن خدمة Render المجانية بتنام ومفيش عندنا كرون.
 */

const REPO = String(process.env.BACKUP_GH_REPO || 'hosamhassan437/masarek-backups').trim();
const TOKEN = String(process.env.BACKUP_GH_TOKEN || '').trim();
const BRANCH = String(process.env.BACKUP_GH_BRANCH || 'main').trim();
const KEEP = Number(process.env.BACKUP_KEEP || 14);
const EVERY_HOURS = Number(process.env.BACKUP_EVERY_HOURS || 20);
// التشغيل التلقائي مقفول افتراضيًا: تفريغ القاعدة بيتم في ذاكرة العملية، وعلى
// نسخة 512MB ده بيقتل السيرفر (OOM) ويعمل loop إعادة تشغيل = 502. لازم
// BACKUP_AUTO=1 عشان يشتغل، وبعد ما التفريغ بقى على القرص مش في الذاكرة.
const AUTO = /^(1|true|yes|on)$/i.test(String(process.env.BACKUP_AUTO || ''));
const RSS_LIMIT_MB = Number(process.env.BACKUP_RSS_LIMIT_MB || 300);
const DIR = 'dumps';

const enabled = () => !!(TOKEN && REPO);

const RUNS = 'public.backup_runs';
let tableReady = null;

/** الجدول بيتعمل من هنا مش من schema.sql، ومؤهل بـ public. عشان مايعتمدش على search_path. */
function ensureTable() {
  if (!tableReady) {
    tableReady = db.exec(`
      CREATE TABLE IF NOT EXISTS public.backup_runs (
        id           SERIAL PRIMARY KEY,
        started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at  TIMESTAMPTZ,
        status       TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','failed')),
        reason       TEXT NOT NULL DEFAULT 'auto',
        file_name    TEXT,
        bytes        BIGINT,
        tables_count INTEGER,
        rows_count   INTEGER,
        error        TEXT
      )`).catch((err) => { tableReady = null; throw err; });
  }
  return tableReady;
}

function qi(name) { return '"' + String(name).replace(/"/g, '""') + '"'; }

function castFor(udt) {
  const u = String(udt || 'text');
  if (u.startsWith('_')) return castFor(u.slice(1)) + '[]';
  return u;
}

async function tableColumns(table) {
  const rows = await db.all(
    `SELECT column_name, udt_name, column_default
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position`, [table]
  );
  return rows;
}

/** ترتيب الجداول بحيث الأب يتحط قبل الابن (عشان المفاتيح الأجنبية). */
async function orderedTables() {
  const tables = (await db.all(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  )).map((r) => r.table_name);

  const fks = await db.all(
    `SELECT con.conrelid::regclass::text AS child, con.confrelid::regclass::text AS parent
       FROM pg_constraint con
       JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE con.contype = 'f' AND n.nspname = 'public'`
  );

  const deps = new Map(tables.map((t) => [t, new Set()]));
  for (const fk of fks) {
    if (fk.child !== fk.parent && deps.has(fk.child)) deps.get(fk.child).add(fk.parent);
  }

  const out = [];
  const done = new Set();
  let guard = 0;
  while (out.length < tables.length && guard++ < tables.length * 4 + 10) {
    for (const t of tables) {
      if (done.has(t)) continue;
      const ready = [...deps.get(t)].every((p) => done.has(p) || !deps.has(p));
      if (ready) { out.push(t); done.add(t); }
    }
  }
  for (const t of tables) if (!done.has(t)) out.push(t); // حلقة مغلقة: نكمّل بأي ترتيب
  return out;
}

/** يبني سكربت SQL كامل بيرجّع البيانات زي ما هي. */
async function buildDump(log = () => {}) {
  const tables = await orderedTables();
  const parts = [];
  let totalRows = 0;

  parts.push('-- مسارك — نسخة احتياطية كاملة (بيانات)');
  parts.push('-- التاريخ: ' + new Date().toISOString());
  parts.push('-- الاسترجاع: قاعدة فاضية، شغّل db/schema.sql، وبعدين نفّذ الملف ده كله.');
  parts.push('BEGIN;');
  parts.push("SET client_encoding = 'UTF8';");
  parts.push("SET standard_conforming_strings = on;");
  parts.push('');

  for (const table of tables) {
    const cols = await tableColumns(table);
    if (!cols.length) continue;
    const names = cols.map((c) => qi(c.column_name)).join(', ');
    const valueExpr = cols.map((c) => {
      const ref = qi(c.column_name);
      const udt = String(c.udt_name || 'text');
      if (udt === 'bytea') {
        // بايتات (ملفات الكتب): base64 أضيق بكتير من hex وبيرجع نفس القيمة بالظبط
        return `CASE WHEN ${ref} IS NULL THEN 'NULL' ELSE 'decode(' || quote_literal(encode(${ref}, 'base64')) || ', ''base64'')' END`;
      }
      const cast = castFor(udt);
      return `CASE WHEN ${ref} IS NULL THEN 'NULL' ELSE quote_literal(${ref}::text) || '::${cast}' END`;
    }).join(" || ', ' || ");

    const rows = await db.all(`SELECT ${valueExpr} AS v FROM public.${qi(table)}`);
    totalRows += rows.length;
    log(`${table}: ${rows.length} صف`);

    parts.push(`-- ${table} (${rows.length} صف)`);
    for (const r of rows) parts.push(`INSERT INTO public.${qi(table)} (${names}) VALUES (${r.v});`);

    // إعادة ضبط الـ sequence بتاع الـ id
    const serial = cols.filter((c) => String(c.column_default || '').startsWith('nextval'));
    for (const c of serial) {
      const seq = `pg_get_serial_sequence('public.${table.replace(/'/g, "''")}', '${String(c.column_name).replace(/'/g, "''")}')`;
      parts.push(
        `SELECT setval(${seq}, GREATEST(COALESCE((SELECT max(${qi(c.column_name)}) FROM public.${qi(table)}), 0), 1), COALESCE((SELECT max(${qi(c.column_name)}) FROM public.${qi(table)}), 0) > 0);`
      );
    }
    parts.push('');
  }

  parts.push('COMMIT;');
  parts.push('');
  return { sql: parts.join('\n'), tables: tables.length, rows: totalRows };
}

async function ghFetch(pathUrl, options = {}) {
  const url = pathUrl.startsWith('https://') ? pathUrl : 'https://api.github.com' + pathUrl;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'masarek-backup',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub ${res.status} ${pathUrl}: ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? null : res.json();
}

async function pushToGitHub(fileName, buf, summary) {
  const tag = fileName.replace(/^masarek-/, 'backup-').replace(/\.sql\.gz$/, '');
  const release = await ghFetch(`/repos/${REPO}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag_name: tag, name: tag, body: summary, draft: false, prerelease: false }),
  });
  const asset = await ghFetch(
    `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(fileName)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/gzip' }, body: buf }
  );
  return { tag, releaseId: release.id, assetId: asset && asset.id, bytes: buf.length };
}

/** يمسح أقدم النسخ ويسيب آخر KEEP نسخة بس. */
async function pruneGitHub() {
  let releases = [];
  try {
    releases = await ghFetch(`/repos/${REPO}/releases?per_page=100`);
  } catch (err) {
    return { deleted: 0, error: err.message };
  }
  if (!Array.isArray(releases)) return { deleted: 0 };
  const backups = releases
    .filter((r) => /^backup-/.test(r.tag_name))
    .sort((a, b) => String(b.tag_name).localeCompare(String(a.tag_name)));
  const extra = backups.slice(KEEP);
  for (const r of extra) {
    await ghFetch(`/repos/${REPO}/releases/${r.id}`, { method: 'DELETE' });
    await ghFetch(`/repos/${REPO}/git/refs/tags/${encodeURIComponent(r.tag_name)}`, { method: 'DELETE' }).catch(() => {});
  }
  return { deleted: extra.length, kept: backups.length - extra.length };
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

async function lastRun() {
  try {
    await ensureTable();
    return await db.one(`SELECT * FROM ${RUNS} ORDER BY id DESC LIMIT 1`);
  } catch (err) {
    return null;
  }
}

/** التفريغ + الرفع + تسجيل النتيجة. */
async function runBackup(reason = 'auto') {
  if (!enabled()) throw new Error('النسخ الاحتياطي مش مضبوط: BACKUP_GH_TOKEN / BACKUP_GH_REPO ناقصين.');
  // حماية: من غيرها التفريغ بياكل الذاكرة ويوقّع العملية كلها (502 للسايت).
  const rssMb = process.memoryUsage().rss / 1048576;
  if (rssMb > RSS_LIMIT_MB) {
    throw new Error(`الذاكرة مش كفاية للنسخة الاحتياطية دلوقتي (${rssMb.toFixed(0)} ميجا من ${RSS_LIMIT_MB}) — جرّب تاني بعد شوية.`);
  }
  await ensureTable();
  const started = await db.one(
    `INSERT INTO ${RUNS} (status, reason) VALUES ('running', $1) RETURNING id`, [reason]
  );
  const id = started.id;
  try {
    const { sql, tables, rows } = await buildDump();
    const buf = zlib.gzipSync(Buffer.from(sql, 'utf8'), { level: 9 });
    const fileName = `masarek-${stamp()}.sql.gz`;
    const pushed = await pushToGitHub(fileName, buf, `نسخة احتياطية: ${tables} جدول · ${rows} صف · ${(buf.length / 1048576).toFixed(1)} ميجا`);
    const pruned = await pruneGitHub();
    await db.query(
      `UPDATE ${RUNS} SET finished_at = now(), status = 'ok', file_name = $2,
              bytes = $3, tables_count = $4, rows_count = $5 WHERE id = $1`,
      [id, fileName, buf.length, tables, rows]
    );
    return { ok: true, fileName, bytes: buf.length, tables, rows, path: pushed.path, pruned };
  } catch (err) {
    await db.query(
      `UPDATE ${RUNS} SET finished_at = now(), status = 'failed', error = $2 WHERE id = $1`,
      [id, String(err.message || err).slice(0, 500)]
    ).catch(() => {});
    throw err;
  }
}

let checking = false;
let lastCheck = 0;

/** بينده من أي طلب: لو عدّى الوقت المحدد من آخر نسخة ناجحة، يعمل واحدة في الخلفية. */
function maybeAutoRun() {
  if (!enabled() || !AUTO) return;
  const now = Date.now();
  if (checking || now - lastCheck < 10 * 60 * 1000) return;
  lastCheck = now;
  checking = true;
  (async () => {
    try {
      const last = await lastRun();
      const lastOk = last && last.status === 'ok' ? new Date(last.finished_at || last.started_at).getTime() : 0;
      const ageHours = (now - lastOk) / 36e5;
      if (ageHours >= EVERY_HOURS) {
        console.log(`[backup] آخر نسخة عمرها ${ageHours.toFixed(1)} ساعة — بيعمل نسخة جديدة`);
        await runBackup('auto');
        console.log('[backup] تمت النسخة');
      }
    } catch (err) {
      console.error('[backup] فشلت النسخة التلقائية:', err.message);
    } finally {
      checking = false;
    }
  })();
}

module.exports = { enabled, auto: () => AUTO, buildDump, runBackup, lastRun, maybeAutoRun, REPO, KEEP, EVERY_HOURS };
