'use strict';
const db = require('./db');

/**
 * الدروس والفيديوهات.
 *
 * - الفيديو لينك يوتيوب بس (مفيش رفع فيديو على السيرفر: الخطة المجانية مالهاش
 *   قرص دائم، والفيديو بيتعرض embedded من youtube-nocookie).
 * - PDF بيتخزن في الداتابيز (bytea) زي الكتب بالظبط.
 * - لينك خارجي بيتفتح في تاب جديد.
 */

const MAX_PDF_MB = Number(process.env.LESSON_PDF_MAX_MB || 12);
const MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024;

/** يستخرج ID فيديو يوتيوب من أي شكل لينك. */
function youtubeId(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  let url;
  try { url = new URL(raw.startsWith('http') ? raw : 'https://' + raw); } catch (e) { return ''; }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const isYt = host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be' ||
    host === 'youtube-nocookie.com' || host === 'music.youtube.com';
  if (!isYt) return '';
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] || '';
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  }
  const v = url.searchParams.get('v');
  if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  const m = url.pathname.match(/\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

function isYoutubeHost(input) {
  const raw = String(input || '').trim();
  if (!raw) return false;
  try {
    const url = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
    return /(^|\.)youtube(-nocookie)?\.com$|(^|\.)youtu\.be$/.test(url.hostname.replace(/^www\./, ''));
  } catch (e) { return false; }
}

const COLS = `id, title, class_id, subject, unit, kind, url, file_name, mime_type,
  description, sort, published, created_at, updated_at,
  CASE WHEN data IS NULL THEN 0 ELSE octet_length(data) END AS byte_size`;

async function listForClass(classId, q = '') {
  const rows = await db.all(
    `SELECT ${COLS} FROM public.lessons
      WHERE published AND (class_id = $1 OR class_id IS NULL)
      ORDER BY sort, id DESC`,
    [classId]
  );
  const term = String(q || '').trim().toLowerCase();
  if (!term) return rows;
  return rows.filter((r) => [r.title, r.subject, r.unit, r.description].join(' ').toLowerCase().includes(term));
}

async function listAll() {
  return db.all(
    `SELECT ${COLS.split(', ').map((c) => 'l.' + c).join(', ')}, c.name AS class_name
       FROM public.lessons l LEFT JOIN public.classes c ON c.id = l.class_id
      ORDER BY l.sort, l.id DESC`
  );
}

async function get(id) {
  return db.one(`SELECT ${COLS}, data FROM public.lessons WHERE id = $1`, [id]);
}

async function fileForStudent(id, classId) {
  return db.one(
    `SELECT id, title, file_name, mime_type, data FROM public.lessons
      WHERE id = $1 AND published AND (class_id = $2 OR class_id IS NULL)`,
    [id, classId]
  );
}

async function save(input) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('عنوان الدرس مطلوب.');
  const classId = input.class_id ? Number(input.class_id) : null;
  const subject = String(input.subject || '').trim();
  const unit = String(input.unit || '').trim();
  const description = String(input.description || '').trim();
  const sort = Number(input.sort) || 0;
  const published = input.published !== false;
  const kind = String(input.kind || 'youtube');
  let url = String(input.url || '').trim();
  let data = null;
  let fileName = '';
  let mimeType = '';

  if (kind === 'youtube') {
    const vid = youtubeId(url);
    if (!vid) {
      throw new Error(isYoutubeHost(url)
        ? 'اللينك يوتيوب بس مش واضح فيه ID الفيديو. انسخ اللينك من زرار «مشاركة» في يوتيوب.'
        : 'خانة الفيديو بتقبل لينك يوتيوب بس (youtu.be أو watch?v= أو shorts). لو عندك ملف، ارفعه كـ PDF.');
    }
    url = vid;
  } else if (kind === 'pdf') {
    if (input.buffer) {
      if (input.buffer.length > MAX_PDF_BYTES) throw new Error(`حجم الملف أكبر من ${MAX_PDF_MB} ميجا.`);
      if (String(input.mime_type || '') !== 'application/pdf') throw new Error('الملف لازم يكون PDF.');
      data = input.buffer;
      fileName = String(input.file_name || 'lesson.pdf');
      mimeType = 'application/pdf';
    }
    if (!data && !input.id) throw new Error('اختار ملف PDF.');
  } else if (kind === 'link') {
    if (!/^https?:\/\//i.test(url)) throw new Error('اللينك لازم يبدأ بـ http أو https.');
  } else {
    throw new Error('نوع الدرس غير معروف.');
  }

  if (input.id) {
    const id = Number(input.id);
    if (kind === 'pdf' && !data) {
      await db.query(
        `UPDATE public.lessons SET title=$2, class_id=$3, subject=$4, unit=$5, kind=$6, url=$7,
                description=$8, sort=$9, published=$10, updated_at=now() WHERE id=$1`,
        [id, title, classId, subject, unit, kind, url, description, sort, published]
      );
    } else {
      await db.query(
        `UPDATE public.lessons SET title=$2, class_id=$3, subject=$4, unit=$5, kind=$6, url=$7,
                description=$8, sort=$9, published=$10, data=$11, file_name=$12, mime_type=$13,
                updated_at=now() WHERE id=$1`,
        [id, title, classId, subject, unit, kind, url, description, sort, published, data, fileName, mimeType]
      );
    }
    return { id };
  }

  const row = await db.one(
    `INSERT INTO public.lessons (title, class_id, subject, unit, kind, url, data, file_name, mime_type, description, sort, published)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [title, classId, subject, unit, kind, url, data, fileName, mimeType, description, sort, published]
  );
  return { id: row.id };
}

async function remove(id) { await db.query('DELETE FROM public.lessons WHERE id = $1', [Number(id)]); }
async function togglePublished(id) {
  await db.query('UPDATE public.lessons SET published = NOT published, updated_at = now() WHERE id = $1', [Number(id)]);
}

module.exports = { youtubeId, isYoutubeHost, listForClass, listAll, get, fileForStudent, save, remove, togglePublished, MAX_PDF_MB };
