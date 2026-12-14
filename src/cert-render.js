'use strict';
/**
 * رسم شهادة التقدير بنفس تصميم الشهادة المعتمد (QUREO / مسارك) على السيرفر نفسه.
 *
 * ليه SVG + resvg: سيرفر Render مالوش كروم ولا بايثون، و resvg بيرسم SVG بخطوط
 * المشروع (مش خطوط النظام) وبيعمل تشكيل عربي صح. النتيجة PNG بمقاس 3509×2481
 * (A4 عرضي 300dpi) زي ما المولد الأصلي بيطلع بالظبط.
 */
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const FONTS_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const BANNER_PNG = path.join(__dirname, '..', 'assets', 'banner-overlay.png');
const BANNER_URI = 'data:image/png;base64,' + fs.readFileSync(BANNER_PNG).toString('base64');

const W = 1123;
const H = 794;
const SCALE = 3.125;
const NAVY = '#1e293e';
const GOLD = '#a88745';
const GOLD_LINE = '#b59a64';
const SIGNATURE = '#284d7e';
const GREY = '#687389';

const GRADES = { 1: 'الأول', 2: 'الثاني', 3: 'الثالث' };

/** نصوص الشهادة حسب المادة (برمجة أو ثقافة مالية) — التصميم واحد. */
function wording(subject, grade, male) {
  const gradeWord = GRADES[Number(grade)] || GRADES[1];
  if (subject === 'finance') {
    return {
      bannerImage: false,
      bannerTitle: 'الثقافة المالية',
      bannerSub: 'MASAREK · FINANCIAL LITERACY',
      body: [
        (male ? 'تقديرًا لاجتهاده وتميزه' : 'تقديرًا لاجتهادها وتميزها') + ' في مادة الثقافة المالية',
        'وإتمام المنهج المقرر بنجاح',
        'للصف ' + gradeWord + ' الثانوي، و' + (male ? 'التزامه ومثابرته' : 'التزامها ومثابرتها') + ' في رحلة التعلم.',
      ],
      role: 'معلم مادة الثقافة المالية',
      granted: male ? 'مُنح بكل حب وتقدير' : 'مُنحت بكل حب وتقدير',
    };
  }
  return {
    bannerImage: true,
    bannerTitle: 'QUREO',
    bannerSub: 'for SPRIX LEARNING · JavaScript',
    body: [
      (male ? 'تقديرًا لاجتهاده وتميزه' : 'تقديرًا لاجتهادها وتميزها') + ' في مادة البرمجة والذكاء الاصطناعي',
      'وإتمام المنهج المقرر وحل تدريبات منصة QUREO اليابانية بنجاح',
      'للصف ' + gradeWord + ' الثانوي، و' + (male ? 'التزامه ومثابرته' : 'التزامها ومثابرتها') + ' في رحلة التعلم الرقمي.',
    ],
    role: 'معلم مادة البرمجة والذكاء الاصطناعي',
    granted: male ? 'مُنح بكل حب وتقدير' : 'مُنحت بكل حب وتقدير',
  };
}

function esc(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sealPoints() {
  const pts = [];
  for (let i = 0; i < 96; i += 1) {
    const a = (i * Math.PI) / 48;
    const r = i % 4 === 0 ? 65 : i % 4 === 2 ? 61 : 64;
    pts.push(`${(151 + Math.cos(a) * r).toFixed(2)},${(230 + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

function bandLines() {
  const out = [];
  for (let i = -10; i < 30; i += 1) {
    out.push(`<line x1="${i * 28}" y1="0" x2="${i * 28 + 250}" y2="250" stroke="#fff" stroke-width="1" opacity="0.07"/>`);
  }
  return out.join('');
}

function lowerLines() {
  const out = [];
  for (let i = 0; i < 22; i += 1) {
    out.push(`<line x1="${630 + i * 29}" y1="460" x2="${960 + i * 29}" y2="794" stroke="#b8c6d8" stroke-width="1" opacity="0.18"/>`);
  }
  return out.join('');
}

/**
 * @param {object} data
 * @param {string} data.name        اسم الطالب زي ما هو في ملفه
 * @param {1|2|3} data.grade        الصف
 * @param {boolean} data.male       صياغة المذكر/المؤنث
 * @param {'programming'|'finance'} [data.subject]
 * @returns {Buffer} PNG
 */
function buildSvg(data) {
  const d = data || {};
  const grade = Number(d.grade) || 1;
  const male = d.male !== false;
  const w = wording(d.subject === 'finance' ? 'finance' : 'programming', grade, male);

  const body = w.body
    .map((line, i) => `<text x="${W / 2}" y="${397 + i * 33 * 1.485}" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Cairo" font-size="33" font-weight="600" fill="${NAVY}">${esc(line)}</text>`)
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff"/><stop offset="100%" stop-color="#f2f5f9"/></linearGradient>
  <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#d5d9df"/><stop offset="25%" stop-color="#f7f9fc"/><stop offset="50%" stop-color="#a2aab6"/><stop offset="76%" stop-color="#f3f5f8"/><stop offset="100%" stop-color="#a9b0ba"/></linearGradient>
  <linearGradient id="inner" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fcfdff"/><stop offset="45%" stop-color="#b8c0cb"/><stop offset="65%" stop-color="#e5e9ef"/><stop offset="100%" stop-color="#929cab"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${lowerLines()}
<path d="M0 674 L610 274 L840 274 L0 794Z" fill="#f5f7fa" opacity="0.7"/>
<rect width="${W}" height="250" fill="${NAVY}"/>
${bandLines()}
<path d="M0 250 H${W}" stroke="${GOLD_LINE}" stroke-width="3"/>
<path d="M118 268 L97 335 L128 320 L143 344 L160 278 M175 272 L195 338 L167 322 L151 345 L140 278" fill="url(#metal)"/>
<polygon points="${sealPoints()}" fill="url(#metal)" stroke="${GOLD_LINE}" stroke-width="1"/>
<circle cx="151" cy="230" r="51" fill="url(#inner)" stroke="#f5f6f8" stroke-width="2"/>
<circle cx="151" cy="230" r="44" fill="none" stroke="#909caa" stroke-width="0.8"/>
<path d="M151 201 L159 219 L179 221 L164 234 L168 254 L151 244 L134 254 L138 234 L123 221 L143 219 Z" fill="#f8fafc" stroke="#9aa5b4" stroke-width="0.9"/>
<path d="M95 770 H1028" stroke="#d6dfea" stroke-width="1"/>

${w.bannerImage
  ? '<image x="235" y="40" width="380" height="155" href="' + BANNER_URI + '" preserveAspectRatio="none"/>'
  : '<text x="618" y="44" text-anchor="end" dominant-baseline="text-before-edge" font-family="Amiri" font-size="56" font-weight="700" fill="#ffffff">' + esc(w.bannerTitle) + '</text>' +
    '<rect x="554" y="131" width="64" height="3" fill="' + GOLD_LINE + '"/>' +
    '<text x="616" y="142" text-anchor="end" dominant-baseline="text-before-edge" font-family="Cairo" font-size="15" font-weight="600" letter-spacing="2.5" fill="#c9d6e6">' + esc(w.bannerSub) + '</text>'}

<text x="1051" y="32" text-anchor="end" dominant-baseline="text-before-edge" font-family="Amiri" font-size="60" font-weight="700" fill="#ffffff">شكر وتقدير</text>
<text x="1051" y="141" text-anchor="end" dominant-baseline="text-before-edge" font-family="Noto Naskh Arabic" font-size="27" fill="#e6ebf5">تُمنح هذه الشهادة بكل فخر إلى</text>

<text x="${W / 2}" y="279" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Amiri" font-size="64" font-weight="700" fill="${GOLD}">${esc(d.name || '')}</text>
${body}
<text x="${W / 2}" y="566" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Cairo" font-size="22" fill="${GREY}">مع أطيب التمنيات بمزيد من التميز والإبداع ومهارات المستقبل.</text>
<text x="${W / 2}" y="590" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Amiri" font-size="34" fill="${NAVY}">${esc(w.granted)}</text>
<text x="${W / 2}" y="678" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Cairo" font-size="21" font-weight="600" fill="${NAVY}">${esc(w.role)}</text>
<text x="${W / 2}" y="716" text-anchor="middle" dominant-baseline="text-before-edge" font-family="Amiri" font-size="30" font-weight="700" fill="${SIGNATURE}">م / حسام حسن عبد الحفيظ</text>
</svg>`;

  return svg;
}

function renderCertificate(data) {
  const svg = buildSvg(data);
  const resvg = new Resvg(svg, {
    font: { fontDirs: [FONTS_DIR], loadSystemFonts: false, defaultFontFamily: 'Amiri' },
    fitTo: { mode: 'width', value: Math.round(W * SCALE) },
    background: '#ffffff',
  });
  return resvg.render().asPng();
}

module.exports = { renderCertificate, buildSvg, wording, W, H, SCALE };
