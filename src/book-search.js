'use strict';
const db = require('./db');

/**
 * بحث محلي في نصوص الكتب المدرسية (من غير embeddings ومن غير أي تكلفة).
 *
 * - النص بيتخزن في public.book_chunks، وكل مقطع مربوط بالكتاب والفصل.
 * - البحث بالكلمات المفتاحية على فهرس tsvector (config = simple، عشان العربي
 *   ملهوش stemmer جاهز في Postgres، والـ simple بيعمل tokenize بس).
 * - التطبيع مهم: نص الكتب بيتسحب من PDF وفيه صور حروف عربية (presentation forms)
 *   وعلامات اتجاه، فبنوحّده هو والسؤال بنفس الطريقة قبل المقارنة.
 */

const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\u061c]/g;

function normAr(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(BIDI, '')
    .replace(/[\u0640]/g, '')
    .replace(/[\u064b-\u0652\u0670\u06d6-\u06ed]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    // نص الـPDF بيكتب «االصطناعي» بدل «الاصطناعي» (قلب الألف واللام من الليجاتشر) — بنصلّحها
    .replace(/اال/g, 'الا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['من', 'في', 'على', 'عن', 'الى', 'إلى', 'التي', 'الذي', 'هو', 'هي', 'ما', 'ماذا', 'كيف', 'لماذا',
  'ايه', 'إيه', 'يعني', 'ازاي', 'إزاي', 'هل', 'مع', 'او', 'أو', 'ثم', 'كل', 'بعض', 'ده', 'دي', 'هذا', 'هذه',
  'انا', 'أنا', 'عايز', 'عاوز', 'ممكن', 'اشرح', 'اشرحلي', 'وضح', 'وضحلي', 'مثال', 'امثلة', 'أمثلة', 'بين', 'عند']);

function keywords(question) {
  const q = normAr(question);
  const words = q
    .split(/[^0-9a-z\u0621-\u064a]+/i)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  const uniq = [];
  for (const w of words) if (!uniq.includes(w)) uniq.push(w);
  return uniq.slice(0, 12);
}

/**
 * أفضل K مقاطع من كتب فصل الطالب.
 * @returns {Promise<Array<{book_title:string, heading:string, content:string, rank:number}>>}
 */
async function search(classId, question, k = 6) {
  if (!classId) return [];
  const words = keywords(question);
  if (!words.length) return [];

  // الأول: كل الكلمات مع بعض (AND) — ده الأدق
  const andQ = words.map((w) => w + ':*').join(' & ');
  const orQ = words.map((w) => w + ':*').join(' | ');
  let rows = [];
  try {
    rows = await db.all(
      `SELECT book_title, heading, content, ts_rank_cd(fts, to_tsquery('simple', $2)) AS rank
         FROM public.book_chunks
        WHERE class_id = $1 AND fts @@ to_tsquery('simple', $2)
        ORDER BY rank DESC, id
        LIMIT $3`,
      [classId, andQ, k]
    );
  } catch (err) {
    console.error('[book-search] fts(and) failed:', err.message);
  }
  if (rows.length < Math.min(3, k)) {
    try {
      const seen = new Set(rows.map((r) => r.content));
      const more = await db.all(
        `SELECT book_title, heading, content,
                ts_rank_cd(fts, to_tsquery('simple', $2)) AS rank
           FROM public.book_chunks
          WHERE class_id = $1 AND fts @@ to_tsquery('simple', $2)
          ORDER BY rank DESC, id
          LIMIT $3`,
        [classId, orQ, k]
      );
      for (const m of more) if (!seen.has(m.content) && rows.length < k) rows.push(m);
    } catch (err) {
      console.error('[book-search] fts(or) failed:', err.message);
    }
  }

  if (!rows.length) {
    const longest = [...words].sort((a, b) => b.length - a.length).slice(0, 2);
    const like = '%' + longest[0] + '%';
    try {
      rows = await db.all(
        `SELECT book_title, heading, content, 0 AS rank
           FROM public.book_chunks
          WHERE class_id = $1 AND norm ILIKE $2
          ORDER BY id LIMIT $3`,
        [classId, like, k]
      );
    } catch (err) {
      console.error('[book-search] like failed:', err.message);
    }
  }
  return rows;
}

/** كتلة نصية جاهزة تدخل في سياق الموديل. */
function asContext(chunks) {
  if (!chunks.length) return '';
  const parts = chunks.map((c, i) => {
    const head = `[${i + 1}] كتاب: ${c.book_title}${c.heading ? ' — ' + c.heading : ''}`;
    return head + '\n' + String(c.content || '').slice(0, 1400);
  });
  return 'مقتطفات من كتب المادة المقررة (ده مرجعك الأساسي في الشرح):\n\n' + parts.join('\n\n');
}

module.exports = { search, asContext, keywords, normAr };
