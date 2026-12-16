'use strict';
/**
 * يرندر صفحات الكتب PDF لصور JPEG ويحطها في جدول public.book_page_images.
 * بيتشغّل بره السيرفر (على جهاز فيه poppler: pdftoppm) عشان السيرفر المجاني
 * (512MB) ميعملش restart وهو بيرندر.
 *
 *   DATABASE_URL=... node scripts/render-book-pages.js            # كل الكتب
 *   DATABASE_URL=... node scripts/render-book-pages.js 4          # كتاب واحد بس
 *
 * بيقرأ الـPDF من عمود books.data، بيرندر عند عرض 900px بجودة 72، وبيرفع على دفعات.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Client } = require('pg');

const WIDTH = 900;
const QUALITY = 72;
const only = process.argv[2] ? Number(process.argv[2]) : null;

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query(`CREATE TABLE IF NOT EXISTS public.book_page_images (
    book_id integer NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
    page_no integer NOT NULL,
    mime text NOT NULL DEFAULT 'image/jpeg',
    bytes bytea NOT NULL,
    width integer, height integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (book_id, page_no))`);

  const books = only
    ? await client.query('SELECT id, title, data FROM public.books WHERE id = $1', [only])
    : await client.query('SELECT id, title, data FROM public.books ORDER BY id');

  for (const book of books.rows) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-' + book.id + '-'));
    const pdf = path.join(dir, 'b.pdf');
    fs.writeFileSync(pdf, book.data);
    execFileSync('pdftoppm', ['-jpeg', '-jpegopt', 'quality=' + QUALITY, '-r', '110',
      '-scale-to-x', String(WIDTH), '-scale-to-y', '-1', pdf, path.join(dir, 'p')]);
    const files = fs.readdirSync(dir).filter((f) => /^p-?\d+\.jpg$/.test(f))
      .sort((a, b) => parseInt(a.match(/(\d+)/)[1], 10) - parseInt(b.match(/(\d+)/)[1], 10));
    for (let i = 0; i < files.length; i += 20) {
      const batch = files.slice(i, i + 20);
      const vals = []; const params = []; let k = 1;
      for (const f of batch) {
        const pageNo = parseInt(f.match(/(\d+)\.jpg$/)[1], 10);
        vals.push(`($${k++},$${k++},$${k++},$${k++})`);
        params.push(book.id, pageNo, 'image/jpeg', fs.readFileSync(path.join(dir, f)));
      }
      await client.query(`INSERT INTO public.book_page_images(book_id,page_no,mime,bytes) VALUES ${vals.join(',')}
        ON CONFLICT (book_id,page_no) DO UPDATE SET bytes=EXCLUDED.bytes, mime=EXCLUDED.mime, created_at=now()`, params);
    }
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('book', book.id, '|', book.title, '| pages:', files.length);
  }
  await client.end();
  console.log('done');
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
