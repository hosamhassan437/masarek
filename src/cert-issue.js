'use strict';
const subjects = require('./subjects');
const certificates = require('./certificates');
const { renderCertificate } = require('./cert-render');

/**
 * إصدار شهادة طالب من لوحة المعلم بزر واحد.
 *
 * المادة بتتحدد من مواد الفصل المفغّلة: لو «الثقافة المالية» مفعّلة للفصل
 * بتتصدر شهادة الثقافة المالية، غير كده شهادة البرمجة والذكاء الاصطناعي.
 * التصميم واحد في الحالتين، اللي بيتغير بس النصوص الخاصة بالمادة.
 */

/** أسماء أولى معروفة للطالبات — نفس القايمة اللي المولد الأصلي بيستخدمها. */
const FEMALE_FIRST_NAMES = new Set([
  'بسمله', 'بسملة', 'بسنت', 'حسناء', 'رضوى', 'شذا', 'مريم', 'ملك', 'نوران',
  'ياسمين', 'اسماء', 'أسماء', 'حبيبه', 'حبيبة', 'رنا', 'سلمى', 'سلمي', 'سندس',
  'شيماء', 'عزه', 'عزة', 'لميس', 'لوجينا', 'نادين', 'هبه', 'هبة', 'ايه', 'آية',
  'ساره', 'سارة', 'نورهان', 'اميره', 'أميرة', 'دعاء', 'منه', 'منة',
  'فاطمه', 'فاطمة', 'جميله', 'مي', 'مى', 'نهى', 'ندى', 'رحمه', 'رحمة',
]);

const SUBJECT_NAMES = {
  programming: 'البرمجة والذكاء الاصطناعي',
  finance: 'الثقافة المالية',
};

function isMale(name) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  return !FEMALE_FIRST_NAMES.has(first);
}

/** رقم الصف من اسم الفصل («ثانية ثانوي» → 2). */
function gradeOf(className) {
  const s = String(className || '');
  if (s.includes('ثالث')) return 3;
  if (s.includes('ثاني')) return 2;
  return 1;
}

/** مفتاح المادة اللي بتتصدر لها شهادة الفصل. */
async function subjectKeyForClass(classId) {
  if (!classId) return 'programming';
  const enabled = await subjects.enabledForClass(classId);
  if (subjects.isEnabled(enabled, 'sprix')) return 'finance';
  return 'programming';
}

async function subjectNameForClass(classId) {
  return SUBJECT_NAMES[await subjectKeyForClass(classId)];
}

/** عنوان الشهادة كامل حسب مادة الفصل («شهادة الثقافة المالية» / «شهادة مسار البرمجة…»). */
async function titleForClass(classId) {
  const key = await subjectKeyForClass(classId);
  return key === 'finance' ? 'شهادة ' + SUBJECT_NAMES.finance : 'شهادة مسار ' + SUBJECT_NAMES.programming;
}

/**
 * بيولّد شهادة الطالب ويحفظها (استبدال، مش تكرار).
 * @param {{id:number,name:string,code:string,class_id:number|null,class_name?:string}} student
 */
async function issueForStudent(student) {
  const subjectKey = await subjectKeyForClass(student.class_id);
  const grade = gradeOf(student.class_name);
  const png = renderCertificate({
    name: student.name,
    grade,
    male: isMale(student.name),
    subject: subjectKey,
  });
  const filename = `${student.code}-${subjectKey === 'finance' ? 'financial-literacy' : 'programming'}.png`;
  const row = await certificates.saveForStudent(student.id, {
    buffer: png,
    mime: 'image/png',
    filename,
    source: 'generated',
    uploadedBy: 'teacher',
  });
  return { row, subjectKey, subjectName: SUBJECT_NAMES[subjectKey], grade };
}

module.exports = { issueForStudent, subjectNameForClass, titleForClass, subjectKeyForClass, gradeOf, isMale, SUBJECT_NAMES };
