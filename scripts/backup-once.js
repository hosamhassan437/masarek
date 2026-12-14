'use strict';
// تفريغ نسخة احتياطية محليًا من غير رفع (للاختبار والاسترجاع اليدوي).
// الاستخدام: DATABASE_URL=... node scripts/backup-once.js /tmp/masarek-dump.sql
const fs = require('fs');
const db = require('../src/db');
const backup = require('../src/backup');

(async () => {
  const out = process.argv[2] || '/tmp/masarek-dump.sql';
  const { sql, tables, rows } = await backup.buildDump((line) => console.log('  ' + line));
  fs.writeFileSync(out, sql);
  console.log(`جداول: ${tables} · صفوف: ${rows} · حجم: ${(sql.length / 1048576).toFixed(2)} ميجا -> ${out}`);
  await db.end();
})().catch((err) => { console.error('فشل:', err.message); process.exit(1); });
