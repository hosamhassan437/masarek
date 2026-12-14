'use strict';
/**
 * كشف حسابات الطلاب كـ PDF عربي (اسم / كود / كلمة سر) لكل صف لوحده.
 *
 * ليه SVG + resvg + pdfkit: pdfkit لوحده بيرسم العربي حروف مقطّعة ومن غير تشكيل،
 * فبنرسم كل صفحة SVG بخطوط المشروع ونحوّلها PNG بـ resvg (بيعمل تشكيل عربي صح)،
 * وبعدين نحط الصور في PDF بصفحات A4.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const { Resvg } = require('@resvg/resvg-js');

const FONTS_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const W = 794;
const H = 1123;
const SCALE = 2;
const ROWS_PER_PAGE = 24;

const esc = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function fmtDate(d) {
  try { return new Date(d).toISOString().slice(0, 10); } catch (err) { return ''; }
}

function pageSvg({ className, rows, page, pages, startIndex }) {
  const headerH = 172;
  const rowH = 34;
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="96" fill="#0f2b46"/>`);
  parts.push(`<text x="${W - 40}" y="52" text-anchor="end" font-family="Cairo" font-weight="700" font-size="27" fill="#ffffff">كشف حسابات الطلاب</text>`);
  parts.push(`<text x="${W - 40}" y="80" text-anchor="end" font-family="Cairo" font-size="15" fill="#c9dcf0">${esc(className)}</text>`);
  parts.push(`<text x="40" y="52" font-family="Cairo" font-weight="700" font-size="18" fill="#ffffff">مسارك</text>`);
  parts.push(`<text x="40" y="76" font-family="Cairo" font-size="12" fill="#c9dcf0">${esc(fmtDate(Date.now()))}</text>`);

  const top = headerH;
  parts.push(`<rect x="34" y="${top}" width="${W - 68}" height="40" rx="8" fill="#eef6ff"/>`);
  parts.push(`<text x="${W - 58}" y="${top + 26}" text-anchor="end" font-family="Cairo" font-weight="700" font-size="15" fill="#0f2b46">الاسم</text>`);
  parts.push(`<text x="430" y="${top + 26}" text-anchor="middle" font-family="Cairo" font-weight="700" font-size="15" fill="#0f2b46">الكود</text>`);
  parts.push(`<text x="250" y="${top + 26}" text-anchor="middle" font-family="Cairo" font-weight="700" font-size="15" fill="#0f2b46">كلمة السر</text>`);
  parts.push(`<text x="76" y="${top + 26}" text-anchor="middle" font-family="Cairo" font-weight="700" font-size="15" fill="#0f2b46">#</text>`);

  rows.forEach((row, i) => {
    const y = top + 40 + i * rowH;
    if (i % 2 === 1) parts.push(`<rect x="34" y="${y}" width="${W - 68}" height="${rowH}" fill="#f7fbff"/>`);
    const base = y + 23;
    parts.push(`<text x="${W - 58}" y="${base}" text-anchor="end" font-family="Cairo" font-size="14" fill="#12283d">${esc(row.name)}</text>`);
    parts.push(`<text x="430" y="${base}" text-anchor="middle" font-family="Cairo" font-size="14" fill="#12283d">${esc(row.code)}</text>`);
    parts.push(`<text x="250" y="${base}" text-anchor="middle" font-family="Cairo" font-size="14" fill="#12283d">${esc(row.password || '—')}</text>`);
    parts.push(`<text x="76" y="${base}" text-anchor="middle" font-family="Cairo" font-size="13" fill="#5d7387">${startIndex + i + 1}</text>`);
  });

  parts.push(`<text x="${W / 2}" y="${H - 34}" text-anchor="middle" font-family="Cairo" font-size="12" fill="#5d7387">صفحة ${page} من ${pages} · ${rows.length} طالب في الصفحة دي</text>`);
  parts.push('</svg>');
  return parts.join('');
}

function renderPagePng(svg) {
  const resvg = new Resvg(svg, {
    font: { fontDirs: [FONTS_DIR], loadSystemFonts: false, defaultFontFamily: 'Cairo' },
    fitTo: { mode: 'width', value: Math.round(W * SCALE) },
    background: '#ffffff',
  });
  return resvg.render().asPng();
}

async function buildPdf({ className, rows }) {
  const chunks = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) chunks.push(rows.slice(i, i + ROWS_PER_PAGE));
  if (!chunks.length) chunks.push([]);

  const images = chunks.map((chunk, idx) => renderPagePng(pageSvg({
    className,
    rows: chunk,
    page: idx + 1,
    pages: chunks.length,
    startIndex: idx * ROWS_PER_PAGE,
  })));

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
      const out = [];
      doc.on('data', (buf) => out.push(buf));
      doc.on('end', () => resolve(Buffer.concat(out)));
      doc.on('error', reject);
      images.forEach((png) => {
        doc.addPage({ size: 'A4', margin: 0 });
        doc.image(png, 0, 0, { width: 595.28, height: 841.89 });
      });
      doc.end();
    } catch (err) { reject(err); }
  });
}

module.exports = { buildPdf, ROWS_PER_PAGE };
