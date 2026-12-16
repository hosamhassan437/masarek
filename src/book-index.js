'use strict';
/**
 * فهرسة كتب المنهج لـ«فكر»: نص كل صفحة + مقاطع + embeddings.
 *
 * - الاستخراج بـpdfjs (JS خالص، مفيش مكتبات نظام).
 * - كل صفحة بتتخزن لوحدها في public.book_pages عشان نقدر نقول «صفحة كام».
 * - كل مقطع بياخد embedding من Gemini (768 بُعد) ويتخزن في public.book_vectors.
 * - لو الـextension أو المفتاح مش متاحين، الفهرسة بتكمل نصيًا بس (البحث بالكلمات).
 */
const db = require('./db');
const providers = require('./assistant-providers');
const { normAr } = require('./book-search');

const DIM = Number(process.env.BOOK_EMBED_DIM || 768);
const MODEL = String(process.env.ASSISTANT_EMBEDDING_MODEL || 'gemini-embedding-001').trim();
const MAX_CHARS = 1100;
const BATCH = 20;            // عدد النصوص في طلب التضمين
const BATCH_PAUSE_MS = 1200;  // تباعد بين الطلبات عشان حد الطبقة المجانية
const RSS_LIMIT_MB = Number(process.env.BOOK_RSS_LIMIT_MB || 380); // فوق كده نوقف قبل ما السيرفر يعمل restart

let schemaReady = false;

async function ensureSchema() {
  if (schemaReady) return;
  try { await db.query('CREATE EXTENSION IF NOT EXISTS vector'); } catch (e) { console.error('[book-index] vector extension:', e.message); }
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.book_pages (
      id       SERIAL PRIMARY KEY,
      book_id  INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      page_no  INTEGER NOT NULL,
      content  TEXT NOT NULL,
      norm     TEXT NOT NULL DEFAULT '',
      chars    INTEGER NOT NULL DEFAULT 0,
      UNIQUE (book_id, page_no)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.book_vectors (
      id         SERIAL PRIMARY KEY,
      book_id    INTEGER NOT NULL,
      class_id   INTEGER NOT NULL,
      page_no    INTEGER NOT NULL,
      chunk_no   INTEGER NOT NULL DEFAULT 0,
      heading    TEXT NOT NULL DEFAULT '',
      content    TEXT NOT NULL,
      norm       TEXT NOT NULL DEFAULT '',
      model      TEXT NOT NULL DEFAULT '',
      dim        INTEGER NOT NULL DEFAULT 0,
      embedding  vector(${DIM})
    )`);
  await db.query('CREATE INDEX IF NOT EXISTS book_vectors_class_idx ON public.book_vectors (class_id, book_id)');
  await db.query('CREATE INDEX IF NOT EXISTS book_vectors_page_idx ON public.book_vectors (book_id, page_no)');
  try {
    await db.query('CREATE INDEX IF NOT EXISTS book_vectors_hnsw ON public.book_vectors USING hnsw (embedding vector_cosine_ops)');
  } catch (e) { /* hnsw مش متاح في بعض الإصدارات — البحث هيفضل شغال بالترتيب المباشر */ }
  schemaReady = true;
}

function rssMb() { return Math.round(process.memoryUsage().rss / (1024 * 1024)); }
function tooHeavy() { return rssMb() > RSS_LIMIT_MB; }

/** استخراج نص كل صفحة من PDF في الذاكرة. */
async function extractPages(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: false,
    disableFontFace: true,
    isEvalSupported: false,
    isOffscreenCanvasSupported: false,
    verbosity: 0,
  }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    if (tooHeavy()) { console.error('[book-index] إيقاف مؤقت: الذاكرة ' + rssMb() + 'MB'); break; }
    try {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const raw = tc.items.map((it) => (it.str || '')).join(' ');
      const text = raw.replace(/\s+/g, ' ').trim();
      if (text) pages.push({ page_no: p, content: text });
      page.cleanup();
    } catch (e) {
      console.error('[book-index] page', p, 'failed:', e.message);
    }
  }
  try { await doc.destroy(); } catch (e) { /* تجاهل */ }
  return pages;
}

/** تقسيم نص صفحة لمقاطع بحجم معقول مع الحفاظ على حدود الكلمات. */
function splitPage(text) {
  const t = String(text || '').trim();
  if (t.length <= MAX_CHARS) return [t];
  const parts = [];
  let rest = t;
  while (rest.length > MAX_CHARS) {
    let cut = rest.lastIndexOf(' ', MAX_CHARS);
    if (cut < MAX_CHARS * 0.5) cut = MAX_CHARS;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

async function embedBatch(texts) {
  const out = [];
  let quotaHit = false;
  for (let i = 0; i < texts.length; i += BATCH) {
    const slice = texts.slice(i, i + BATCH);
    if (quotaHit) { out.push(...slice.map(() => null)); continue; }
    try {
      const vecs = await providers.embedTexts({ model: MODEL, texts: slice, dim: DIM });
      if (vecs.length === slice.length) { out.push(...vecs); }
      else { out.push(...slice.map(() => null)); }
    } catch (e) {
      console.error('[book-index] batch embed failed:', e.message);
      out.push(...slice.map(() => null));
      if (e.status === 429) {
        quotaHit = true;
        console.error('[book-index] خلص حد التضمين المجاني — هيكمّل من غير متجهات وهيبقى البحث بالكلمات');
      }
    }
    await new Promise((r) => setTimeout(r, BATCH_PAUSE_MS));
  }
  return out;
}

function vectorLiteral(vec) {
  return '[' + vec.map((v) => (Number.isFinite(v) ? Number(v.toFixed(6)) : 0)).join(',') + ']';
}

/** فهرسة كتاب واحد (بيستبدل أي فهرسة قديمة له). */
async function indexBook(bookId, { embeddings = true } = {}) {
  await ensureSchema();
  const book = await db.one('SELECT id, class_id, title, data FROM public.books WHERE id = $1', [bookId]);
  if (!book) throw new Error('الكتاب مش موجود.');

  const pages = await extractPages(book.data);
  book.data = null; // نسيب الذاكرة تتحرر
  if (!pages.length) throw new Error('مفيش نص مستخرج من الكتاب.');

  await db.query('DELETE FROM public.book_pages WHERE book_id = $1', [bookId]);
  await db.query('DELETE FROM public.book_vectors WHERE book_id = $1', [bookId]);

  for (const p of pages) {
    await db.query(
      `INSERT INTO public.book_pages (book_id, class_id, page_no, content, norm, chars)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (book_id, page_no) DO UPDATE SET content = EXCLUDED.content, norm = EXCLUDED.norm, chars = EXCLUDED.chars`,
      [bookId, book.class_id, p.page_no, p.content, normAr(p.content), p.content.length]
    );
  }

  const rows = [];
  for (const p of pages) {
    const pieces = splitPage(p.content);
    pieces.forEach((piece, i) => {
      rows.push({
        page_no: p.page_no,
        chunk_no: i,
        heading: p.content.slice(0, 90),
        content: piece,
        norm: normAr(piece),
      });
    });
  }

  const vectors = embeddings ? await embedBatch(rows.map((r) => r.content)) : rows.map(() => null);
  let stored = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const vec = vectors[i];
    await db.query(
      `INSERT INTO public.book_vectors (book_id, class_id, page_no, chunk_no, heading, content, norm, model, dim, embedding)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::vector)`,
      [bookId, book.class_id, r.page_no, r.chunk_no, r.heading, r.content, r.norm,
        vec ? MODEL : '', vec ? vec.length : 0, vec ? vectorLiteral(vec) : null]
    );
    stored += 1;
  }

  const withVec = vectors.filter(Boolean).length;
  console.log(`[book-index] كتاب ${bookId}: ${pages.length} صفحة · ${stored} مقطع · ${withVec} embedding`);
  return { bookId, pages: pages.length, chunks: stored, embeddings: withVec, title: book.title };
}

/** فهرسة كل الكتب (أو الناقص منها). */
async function indexAll({ force = false, embeddings = true } = {}) {
  await ensureSchema();
  const books = await db.all('SELECT id, title FROM public.books ORDER BY id');
  const out = [];
  for (const b of books) {
    const have = await db.one('SELECT count(*)::int AS n FROM public.book_vectors WHERE book_id = $1 AND dim > 0', [b.id]);
    if (!force && have && have.n > 0) { out.push({ bookId: b.id, skipped: true, title: b.title }); continue; }
    try {
      out.push(await indexBook(b.id, { embeddings }));
    } catch (e) {
      console.error('[book-index] فشل كتاب', b.id, e.message);
      out.push({ bookId: b.id, error: e.message, title: b.title });
    }
  }
  return out;
}

module.exports = { ensureSchema, indexBook, indexAll, extractPages, splitPage, embedBatch, rssMb, DIM, MODEL };
