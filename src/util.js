'use strict';

const TZ = process.env.APP_TZ || 'Africa/Cairo';
const AR_DATE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ,
});
const AR_DAY = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', timeZone: TZ });
const AR_SHORT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: TZ });
const AR_SHORT_Y = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
const AR_TIME = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: TZ });

/** يقبل Date أو 'YYYY-MM-DD' أو timestamptz ويرجّع 'YYYY-MM-DD' */
function isoDay(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value);
  return s.slice(0, 10);
}

/** 'YYYY-MM-DD' -> Date آمن (من غير إزاحة التوقيت) */
function dayDate(value) {
  const s = isoDay(value);
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function fmtDate(value) {
  const d = dayDate(value);
  return d ? AR_DATE.format(d) : '';
}

function fmtShort(value) {
  const d = dayDate(value);
  if (!d) return '';
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return (sameYear ? AR_SHORT : AR_SHORT_Y).format(d);
}

function fmtDayName(value) {
  const d = dayDate(value);
  return d ? AR_DAY.format(d) : '';
}

/** وقت زي «٣:٤٠ م» بتوقيت المنصة */
function fmtTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : AR_TIME.format(d);
}

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function daysUntil(value) {
  const d = dayDate(value);
  if (!d) return null;
  const t = dayDate(todayIso());
  return Math.round((d - t) / 86400000);
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function pct(part, total) {
  const t = num(total, 0);
  if (!t) return 0;
  return Math.max(0, Math.min(100, Math.round((num(part, 0) / t) * 100)));
}

function fmtScore(score, max) {
  if (score === null || score === undefined || score === '') return '';
  const s = Number(score);
  const m = num(max, 10);
  return `${Number.isInteger(s) ? s : s.toFixed(1)} / ${m}`;
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(rows) {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * نص فيه أرقام متصلة بشرطة (زي «الفصول 1-4») بيتقلب في العربي، فبنعزل الجزء
 * الرقمي في span اتجاهه LTR. بيرجّع HTML آمن (بيعمل escape الأول).
 */
function bidiNumbers(text) {
  const safe = String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return safe.replace(/(\d+(?:\s*[-–—]\s*\d+)+)/g, '<span dir="ltr">$1</span>');
}

module.exports = {
  TZ, isoDay, fmtDate, fmtShort, fmtDayName, fmtTime, todayIso, daysUntil, num, pct, fmtScore, toCsv, bidiNumbers,
};
