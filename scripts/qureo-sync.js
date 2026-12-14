'use strict';
/**
 * تشغيل مزامنة QUREO من السيرفر مباشرة.
 *
 *   QUREO_ENC_KEY=... node scripts/qureo-sync.js --limit 3
 *   ... --delay 2000        تأخير بين الطلبة بالمللي ثانية
 *   ... --codes S1-01,S2-01 طلبة بعينهم
 *
 * محتاج نفس متغيرات البيئة بتاعة السيرفر (DATABASE_URL أو التخزين المحلي).
 */
const db = require('../src/db');
const qureo = require('../src/qureo');
const secrets = require('../src/secrets');
const sync = require('../src/qureo-sync');

async function main() {
  const args = process.argv.slice(2);
  const flag = (name, def) => {
    const i = args.indexOf('--' + name);
    return i === -1 ? def : args[i + 1];
  };
  const limit = Number(flag('limit', '3')) || 3;
  const delay = Number(flag('delay', '1500')) || 1500;
  const codes = (flag('codes', '') || '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);

  if (!secrets.hasKey()) {
    console.error('QUREO_ENC_KEY مش متظبط.');
    process.exit(1);
  }
  await db.init();
  if (codes.length) {
    const all = await sync.candidates();
    const picked = all.filter((s) => codes.includes(s.code));
    const { results, stopped } = await qureo.syncMany(picked, { limit: picked.length, delayMs: delay });
    for (const r of results) {
      if (r.ok) console.log(`${r.code}  ${r.data.chaptersDone}/${r.data.chaptersTotal} فصل · ${r.data.diamonds} ألماسة · ${r.data.lastActivity ? new Date(r.data.lastActivity).toISOString() : '—'}`);
      else console.log(`${r.code}  فشل: ${r.kind}: ${r.error}`);
    }
    if (stopped) console.log('وقف:', stopped);
  } else {
    const report = await sync.runSync({ limit, trigger: 'cli', delayMs: delay });
    console.log(JSON.stringify(report, null, 2));
  }
  await db.end();
}

main().catch((err) => { console.error('فشل:', err.message); process.exit(1); });
