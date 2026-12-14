'use strict';
/**
 * تحديث أسماء الطلاب من قائمة نصية.
 *
 * الشكل المقبول لكل سطر (أي واحد من دول):
 *   S2-01 أحمد محمد علي
 *   S2-01, أحمد محمد علي
 *   S2-01	أحمد محمد علي
 * أو اسم لوحده في كل سطر — وقتها بيتوزّع بالترتيب على أكواد الفصل (S2-01، S2-02، ...).
 * السطور اللي بتبدأ بـ # بتتجاهل.
 */

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * @param {string} text النص اللي جاي من المعلم
 * @param {string[]} codes أكواد الفصل بالترتيب
 * @returns {{updates: {code: string, name: string, source: string}[], problems: string[], positionalCount: number}}
 */
function parseNameList(text, codes) {
  const updates = [];
  const problems = [];
  const seen = new Set();
  let positional = 0;

  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\u200f|\u200e/g, '').trim())
    .filter((l) => l && !l.startsWith('#'));

  lines.forEach((line, index) => {
    const withCode = /^([A-Za-z]{1,2}\d{1,2}\s*[-–]\s*\d{1,3})(?:[\s,:،\t]+)(.+)$/.exec(line);
    if (withCode) {
      const code = normalizeCode(withCode[1]).replace(/[–]/g, '-').replace(/^([A-Za-z]+)(\d+)-(\d+)$/, (m, p, a, b) => `${p}${Number(a)}-${b.padStart(2, '0')}`);
      const name = withCode[2].trim();
      if (seen.has(code)) { problems.push(`السطر ${index + 1}: الكود ${code} متكرر — اتجاهل.`); return; }
      seen.add(code);
      updates.push({ code, name, source: `السطر ${index + 1}` });
      return;
    }
    // كود من غير اسم — غالبًا سطر ناقص، منسجّلش عليه حاجة
    const bareCode = /^([A-Za-z]{1,2}\d{1,2}\s*[-–]\s*\d{1,3})$/.exec(line);
    if (bareCode) {
      problems.push(`السطر ${index + 1}: الكود ${normalizeCode(bareCode[1])} من غير اسم — اتجاهل.`);
      return;
    }
    // اسم لوحده: بيتوزّع بالترتيب على أكواد الفصل
    positional += 1;
    const code = codes[positional - 1];
    if (!code) { problems.push(`السطر ${index + 1}: مفيش كود فاضي للاسم ده (عدد الأسماء أكبر من عدد الأكواد).`); return; }
    if (seen.has(code)) { problems.push(`السطر ${index + 1}: الكود ${code} اتحدد قبل كده — اتجاهل.`); return; }
    seen.add(code);
    updates.push({ code, name: line, source: `السطر ${index + 1} (بالترتيب)` });
  });

  return { updates, problems, positionalCount: positional };
}

module.exports = { parseNameList, normalizeCode };
