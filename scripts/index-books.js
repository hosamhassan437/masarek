'use strict';
/**
 * تخزين نصوص الكتب في public.book_chunks.
 * الاستخدام: DATABASE_URL=... node scripts/index-books.js /tmp/chunks.jsonl
 * (ملف JSONL: {book_id, class_id, idx, heading, content, norm})
 */
const fs = require('fs');
const db = require('../src/db');

(async () => {
  const file = process.argv[2] || '/tmp/chunks.jsonl';
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

  await db.exec(`
    CREATE TABLE IF NOT EXISTS public.book_chunks (
      id         SERIAL PRIMARY KEY,
      book_id    INTEGER NOT NULL,
      class_id   INTEGER NOT NULL,
      book_title TEXT NOT NULL DEFAULT '',
      idx        INTEGER NOT NULL DEFAULT 0,
      heading    TEXT NOT NULL DEFAULT '',
      content    TEXT NOT NULL,
      norm       TEXT NOT NULL,
      fts        tsvector GENERATED ALWAYS AS (to_tsvector('simple', norm)) STORED
    );
    CREATE INDEX IF NOT EXISTS book_chunks_fts_idx ON public.book_chunks USING gin (fts);
    CREATE INDEX IF NOT EXISTS book_chunks_class_idx ON public.book_chunks (class_id, book_id);
  `);

  const titles = new Map((await db.all('SELECT id, title FROM public.books')).map((b) => [b.id, b.title]));
  await db.query('DELETE FROM public.book_chunks');
  let n = 0;
  for (const r of rows) {
    await db.query(
      `INSERT INTO public.book_chunks (book_id, class_id, book_title, idx, heading, content, norm)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [r.book_id, r.class_id, titles.get(r.book_id) || ('كتاب ' + r.book_id), r.idx, r.heading || '', r.content, r.norm]
    );
    n += 1;
  }
  const stat = await db.all(
    `SELECT book_id, book_title, class_id, count(*)::int AS chunks, round(avg(length(content)))::int AS avg_len
       FROM public.book_chunks GROUP BY 1,2,3 ORDER BY 1`
  );
  console.log('اتخزن', n, 'مقطع');
  stat.forEach((s) => console.log(`- كتاب ${s.book_id} (فصل ${s.class_id}): ${s.chunks} مقطع · متوسط ${s.avg_len} حرف · ${s.book_title.slice(0, 50)}`));
  await db.end();
})().catch(async (err) => {
  console.error('فشل:', err.message);
  try { await db.end(); } catch (e) {}
  process.exit(1);
});
