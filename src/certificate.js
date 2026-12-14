'use strict';
const path = require('path');
const PDFDocument = require('pdfkit');

/**
 * شهادة إتمام بصيغة PDF لكل طالب، بتتولّد على السيرفر نفسه.
 *
 * ليه بنولّدها عندنا: منصة QUREO محجوبة جغرافيًا عن سيرفر Render، وأي تحميل
 * منها كان هيحتاج دخول بحساب الطالب على QUREO. الشهادة هنا بتتولّد من بيانات
 * التقدّم المحفوظة عندنا، فالتحميل بيشتغل من أي موبايل من غير أي تسجيل دخول
 * تاني، وبيتسيف كملف PDF عادي.
 *
 * ملاحظات على العربي في PDFKit:
 * - PDFKit بيرتّب العربي (bidi) ويوصّل الحروف بنفسه، فبنبعت النص منطقي عادي.
 * - المسافة العادية بتضيع عند حدود المقاطع (عربي/أرقام/لاتيني)، فبنستخدم
 *   مسافة غير قابلة للكسر (U+00A0) جوه السطر العربي.
 * - الكلمات اللاتينية جوه سطر عربي بتتقلب حروفها، فبنرسمها كمقطع منفصل
 *   بموضعه المحسوب (line() تحت).
 */

const FONT_REGULAR = path.join(__dirname, '..', 'assets', 'fonts', 'Amiri-Regular.ttf');
const FONT_BOLD = path.join(__dirname, '..', 'assets', 'fonts', 'Amiri-Bold.ttf');
const LOGO = path.join(__dirname, '..', 'public', 'img', 'logo-hero-transparent.png');

const NAVY = '#081827';
const NAVY_2 = '#14375a';
const SKY = '#8fb8dd';
const WHITE = '#ffffff';
const NBSP = '\u00A0';

/** مسافة غير قابلة للكسر مكان المسافات العادية في النص العربي. */
function ar(text) {
  return String(text == null ? '' : text).replace(/ +/g, NBSP);
}

function dotGrid(doc, W, H) {
  doc.save();
  doc.fillOpacity(0.05).fillColor(WHITE);
  for (let y = 18; y < H; y += 22) {
    for (let x = 18; x < W; x += 22) doc.circle(x, y, 0.7).fill();
  }
  doc.restore();
}

function pathCurve(doc, W) {
  doc.save();
  doc.lineWidth(1.1).strokeColor(SKY).strokeOpacity(0.22).dash(5, 7);
  doc.moveTo(W * 0.58, 30).bezierCurveTo(W * 0.72, 60, W * 0.8, 24, W * 0.93, 52).stroke();
  doc.undash();
  doc.fillOpacity(0.35).fillColor(NAVY).strokeColor(SKY).strokeOpacity(0.35);
  [[W * 0.58, 30], [W * 0.93, 52]].forEach(([x, y]) => doc.circle(x, y, 3).fillAndStroke(NAVY, SKY));
  doc.restore();
}

/**
 * بيرسم سطر من مقاطع (عربي/لاتيني) بترتيب من اليمين للشمال، متوسّط حول centerX.
 * parts: [{ t, f: 'ar'|'arB'|'lat'|'latB', size, color, opacity }]
 */
function line(doc, parts, centerX, y, gap) {
  const g = gap == null ? 4 : gap;
  const widths = parts.map((p) => {
    doc.font(p.f).fontSize(p.size);
    return doc.widthOfString(p.t);
  });
  const total = widths.reduce((a, b) => a + b, 0) + g * Math.max(0, parts.length - 1);
  let x = centerX + total / 2;
  parts.forEach((p, i) => {
    x -= widths[i];
    doc.font(p.f).fontSize(p.size).fillColor(p.color || WHITE).fillOpacity(p.opacity == null ? 1 : p.opacity);
    doc.text(p.t, x, y, { lineBreak: false });
    x -= g;
  });
}

/**
 * @param {object} data
 * @param {string} data.name        اسم الطالب بالعربي
 * @param {string} data.code        كود الطالب (S2-04)
 * @param {number} data.done        عدد الفصول المكتملة
 * @param {number} data.total       إجمالي الفصول
 * @param {string} data.dateText    تاريخ الإصدار جاهز للعرض (24 نوفمبر 2026)
 * @param {string} [data.site]      رابط المنصة
 * @param {string} [data.teacher]   اسم المعلم بالعربي
 * @param {string} [data.teacherEn] اسم المعلم بالإنجليزي
 * @returns {Promise<Buffer>}
 */
function buildCertificate(data) {
  const d = data || {};
  const site = d.site || 'masarek.onrender.com';
  const teacherAr = d.teacher || 'مستر حسام حسن';
  const teacherEn = d.teacherEn || 'Mr. Hosam Hassan Abdelhafeez';
  const done = Number(d.done) || 0;
  const total = Number(d.total) || 0;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      info: {
        Title: 'شهادة إتمام - ' + (d.name || ''),
        Author: 'مسارك',
        Subject: 'شهادة إتمام مسار QUREO',
        Creator: 'مسارك',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('ar', FONT_REGULAR);
    doc.registerFont('arB', FONT_BOLD);
    doc.registerFont('lat', 'Helvetica');
    doc.registerFont('latB', 'Helvetica-Bold');

    const W = doc.page.width;
    const H = doc.page.height;
    const cx = W / 2;

    // خلفية
    doc.rect(0, 0, W, H).fill(NAVY);
    doc.save();
    doc.fillOpacity(0.75).fillColor(NAVY_2).circle(W * 0.86, -40, 300).fill();
    doc.fillOpacity(0.35).fillColor('#1b4670').circle(W * 0.06, H + 60, 240).fill();
    doc.restore();
    dotGrid(doc, W, H);
    pathCurve(doc, W);

    // إطار
    doc.save();
    doc.roundedRect(26, 26, W - 52, H - 52, 14).lineWidth(1.2).strokeColor(SKY).strokeOpacity(0.32).stroke();
    doc.restore();

    // شعار
    try {
      doc.image(LOGO, (W - 180) / 2, 42, { fit: [180, 92], align: 'center' });
    } catch (err) { /* الشعار مش أساسي، لو غاب الشهادة تفضل سليمة */ }

    // العنوان
    line(doc, [{ t: ar('شهادة إتمام'), f: 'arB', size: 38 }], cx, 150);
    doc.save();
    doc.rect(cx - 46, 204, 92, 3).fillColor(SKY).fillOpacity(0.9).fill();
    doc.restore();

    // المتن
    line(doc, [{ t: ar('تُمنح هذه الشهادة إلى الطالب'), f: 'ar', size: 15, opacity: 0.68 }], cx, 226);

    line(doc, [{ t: ar(d.name || ''), f: 'arB', size: 31 }], cx, 254, 0);

    line(
      doc,
      [
        { t: ar('لإتمامه بنجاح مسار البرمجة والذكاء الاصطناعي على منصة'), f: 'ar', size: 15, opacity: 0.82 },
        { t: 'QUREO', f: 'latB', size: 14, color: SKY, opacity: 0.95 },
      ],
      cx,
      314,
      6
    );

    // الأرقام بتترسم كمقطع لوحدها لأن PDFKit بيقلبها لو دخلت جوه سطر عربي
    const countParts = total
      ? [
          { t: ar('بإجمالي'), f: 'ar', size: 13.5, opacity: 0.62 },
          { t: String(done), f: 'ar', size: 13.5, opacity: 0.72 },
          { t: ar('فصلًا مكتملًا من أصل'), f: 'ar', size: 13.5, opacity: 0.62 },
          { t: String(total), f: 'ar', size: 13.5, opacity: 0.72 },
          { t: ar('فصلًا'), f: 'ar', size: 13.5, opacity: 0.62 },
        ]
      : [
          { t: ar('بإجمالي'), f: 'ar', size: 13.5, opacity: 0.62 },
          { t: String(done), f: 'ar', size: 13.5, opacity: 0.72 },
          { t: ar('فصلًا مكتملًا'), f: 'ar', size: 13.5, opacity: 0.62 },
        ];
    line(doc, countParts, cx, 344);

    if (d.dateText) {
      const dateParts = String(d.dateText).split(' ').map((w, i) => ({
        t: /^[0-9]+$/.test(w) ? w : ar(w),
        f: 'ar',
        size: 13.5,
        color: SKY,
        opacity: i === 0 ? 0.9 : 0.9,
      }));
      line(doc, [{ t: ar('صادرة في'), f: 'ar', size: 13.5, color: SKY, opacity: 0.9 }, ...dateParts], cx, 376, 6);
    }

    // خط فاصل
    doc.save();
    doc.moveTo(120, 434).lineTo(W - 120, 434).lineWidth(0.8).strokeColor(WHITE).strokeOpacity(0.16).stroke();
    doc.restore();

    // التوقيع (يمين)
    const sigRight = W - 120;
    doc.save();
    doc.moveTo(sigRight - 180, 468).lineTo(sigRight, 468).lineWidth(0.8).strokeColor(SKY).strokeOpacity(0.45).stroke();
    doc.restore();
    doc.font('arB').fontSize(16).fillColor(WHITE).fillOpacity(0.95);
    doc.text(ar(teacherAr), sigRight - 260, 476, { width: 260, align: 'right' });
    doc.font('lat').fontSize(9.5).fillColor(WHITE).fillOpacity(0.55);
    doc.text(teacherEn, sigRight - 260, 500, { width: 260, align: 'right' });
    doc.font('ar').fontSize(10).fillColor(WHITE).fillOpacity(0.45);
    doc.text(ar('مُدرّس المادة'), sigRight - 260, 514, { width: 260, align: 'right' });

    // بيانات التحقق (شمال)
    if (d.code) {
      line(
        doc,
        [
          { t: ar('كود الطالب:'), f: 'ar', size: 11, opacity: 0.55 },
          { t: String(d.code), f: 'lat', size: 10.5, opacity: 0.6 },
        ],
        240,
        476,
        5
      );
    }
    doc.font('lat').fontSize(9.5).fillColor(WHITE).fillOpacity(0.4);
    doc.text(site, 120, 498, { width: 240, align: 'left' });
    doc.font('ar').fontSize(10).fillColor(WHITE).fillOpacity(0.4);
    doc.text(ar('شهادة صادرة من منصة مسارك'), 120, 514, { width: 240, align: 'left' });

    doc.end();
  });
}

module.exports = { buildCertificate };
