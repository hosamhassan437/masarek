'use strict';
/**
 * استرجاع من كتب المنهج لـ«فكر»: إعادة صياغة السؤال → بحث دلالي (pgvector) + بحث بالكلمات → أفضل المقاطع.
 * كل مقطع بيرجع معاه الكتاب ورقم الصفحة عشان الإجابة تتوثّق.
 */
const db = require('./db');
const providers = require('./assistant-providers');
const bookSearch = require('./book-search');
const { DIM, MODEL } = require('./book-index');

const MIN_SCORE = Number(process.env.BOOK_MIN_SCORE || 0.62);

/** إعادة صياغة سؤال الطالب بكلمات مفتاحية أقرب لنص الكتاب. */
async function rephrase(question) {
  const q = String(question || '').trim();
  if (q.length < 6) return q;
  try {
    const out = await providers.generate({
      chain: ['gemini'],
      system: 'أعد صياغة سؤال الطالب كسؤال بحث قصير بكلمات مفتاحية تعليمية (بدون شرح وبدون إجابة). سطر واحد فقط.',
      context: '',
      messages: [{ role: 'user', content: q }],
      maxTokens: 60,
      timeoutMs: 12000,
      webSearch: false,
      role: 'rephrase',
    });
    const line = String(out.text || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
    return line.slice(0, 220) || q;
  } catch (e) {
    return q;
  }
}

function vectorLiteral(vec) {
  return '[' + vec.map((v) => (Number.isFinite(v) ? Number(v.toFixed(6)) : 0)).join(',') + ']';
}

async function vectorSearch(classId, vec, k = 6) {
  try {
    return await db.all(
      `SELECT v.book_id, v.page_no, v.heading, v.content,
              b.title AS book_title,
              1 - (v.embedding <=> $1::vector) AS score
         FROM public.book_vectors v
         JOIN public.books b ON b.id = v.book_id
        WHERE v.dim > 0 AND ($2::int IS NULL OR v.class_id = $2)
        ORDER BY v.embedding <=> $1::vector
        LIMIT $3`,
      [vectorLiteral(vec), classId || null, k]
    );
  } catch (e) {
    console.error('[book-rag] vector search failed:', e.message);
    return [];
  }
}

/** المقاطع اللي فيها رقم صفحة (لو الكتاب اتفهرس بالنظام الجديد). */
async function lexicalSearch(classId, question, k = 6) {
  const words = bookSearch.keywords(question);
  if (!words.length) return [];
  const run = async (tsq) => db.all(
    `SELECT v.book_id, v.page_no, v.heading, v.content,
            b.title AS book_title,
            ts_rank_cd(to_tsvector('simple', v.norm), to_tsquery('simple', $2)) AS score
       FROM public.book_vectors v
       JOIN public.books b ON b.id = v.book_id
      WHERE ($1::int IS NULL OR v.class_id = $1) AND to_tsvector('simple', v.norm) @@ to_tsquery('simple', $2)
      ORDER BY score DESC
      LIMIT $3`,
    [classId || null, tsq, k]
  );
  const andQ = words.map((w) => w + ':*').join(' & ');
  const orQ = words.map((w) => w + ':*').join(' | ');
  try {
    let rows = await run(andQ);
    if (rows.length) return rows;
    rows = await run(orQ);              // أي كلمة من كلمات السؤال
    if (rows.length) return rows;
    // آخر حل: تشابه نصي (pg_trgm) على أطول كلمة
    const longest = [...words].sort((a, b) => b.length - a.length)[0];
    return await db.all(
      `SELECT v.book_id, v.page_no, v.heading, v.content,
              b.title AS book_title,
              similarity(v.norm, $2) AS score
         FROM public.book_vectors v
         JOIN public.books b ON b.id = v.book_id
        WHERE ($1::int IS NULL OR v.class_id = $1) AND v.norm ILIKE '%' || $2 || '%'
        ORDER BY score DESC
        LIMIT $3`,
      [classId || null, longest, k]
    );
  } catch (e) {
    console.error('[book-rag] lexical search failed:', e.message);
    return [];
  }
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const r of list) {
    const key = `${r.book_id}:${r.page_no}:${String(r.content).slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/**
 * البحث الكامل: بيرجّع {chunks, context, sources, best, rephrased, inBooks}
 * inBooks=false يعني مفيش مقطع فوق الحد ⇒ الإجابة مش من المنهج.
 */
async function search(classId, question, { k = 6 } = {}) {
  if (classId === undefined) return { chunks: [], context: '', sources: [], best: 0, rephrased: '', inBooks: false };
  const rephrased = await rephrase(question);

  let vec = null;
  try {
    vec = await providers.embedText({ model: MODEL, text: rephrased, dim: DIM });
  } catch (e) {
    console.error('[book-rag] embed question failed:', e.message);
  }

  const sem = vec ? await vectorSearch(classId, vec, k) : [];
  const lex = await lexicalSearch(classId, question, k);
  const merged = dedupe([...sem, ...lex]).slice(0, k);
  const best = sem.length ? Number(sem[0].score) || 0 : 0;
  const inBooks = best >= MIN_SCORE || lex.length > 0;

  const chunks = merged.map((r) => ({
    book_id: r.book_id,
    book_title: r.book_title,
    page_no: r.page_no,
    heading: r.heading,
    content: r.content,
    score: Number(r.score) || 0,
  }));

  const context = chunks.length
    ? 'مقتطفات من كتب المنهج المقرر (دي المرجع الأساسي، والكتاب والصفحة مكتوبين قبل كل مقطع):\n\n' +
      chunks.map((c, i) => `[${i + 1}] ${c.book_title} — صفحة ${c.page_no}\n${String(c.content).slice(0, 1200)}`).join('\n\n')
    : '';

  const sources = chunks.slice(0, 3).map((c) => ({
    title: `${c.book_title} — صفحة ${c.page_no}`,
    url: `/books/${c.book_id}/page/${c.page_no}`,
    page: c.page_no,
    bookId: c.book_id,
  }));

  return { chunks, context, sources, best, rephrased, inBooks };
}

module.exports = { search, rephrase, MIN_SCORE };
