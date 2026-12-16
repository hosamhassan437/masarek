'use strict';
const db = require('./db');
const provider = require('./assistant-provider');
const providers = require('./assistant-providers');
const subjects = require('./subjects');
const certIssue = require('./cert-issue');
const certificates = require('./certificates');
const U = require('./util');
const bookRag = require('./book-rag');

/**
 * «فكر» — المساعد الدراسي على المنصة.
 *
 * - المفتاح على السيرفر بس (متغير بيئة)، وعمره ما بيوصل للمتصفح.
 * - السياق بيتجمع من الداتابيز وقت السؤال، ومحدود ببيانات الطالب نفسه.
 * - المحادثة محفوظة في assistant_messages، وبنبعت آخر 6 رسائل بس للموديل.
 * - حدود استهلاك: 15 رسالة/طالب/يوم، 3/دقيقة، و400 رسالة للمنصة في اليوم.
 */

const LIMITS = {
  perDay: Number(process.env.ASSISTANT_PER_DAY || 15),
  perMinute: Number(process.env.ASSISTANT_PER_MINUTE || 3),
  platformPerDay: Number(process.env.ASSISTANT_PLATFORM_PER_DAY || 400),
  // سقف المنصة في الدقيقة: أقل من حد المزوّد (10 RPM في النسخة المجانية) بهامش أمان
  platformPerMinute: Number(process.env.ASSISTANT_PLATFORM_PER_MINUTE || 8),
  maxTokens: Number(process.env.ASSISTANT_MAX_TOKENS || 350),
  history: 6,
  topK: Number(process.env.ASSISTANT_TOP_K || 6),
  maxQuestion: 800,
  timeoutMs: 30000,
};

/** هل المفتاح متظبط على السيرفر؟ */
function ready() {
  return providers.readySync();
}

const SYSTEM = [
  'أنت «فكر»، مساعد دراسي داخل منصة «مسارك» لمدرسة ثانوية مصرية.',
  'الطلبة بيراجعوا معاك مواد: البرمجة والذكاء الاصطناعي (مسار QUREO بجافاسكريبت)، الثقافة المالية (منصة SPRIX)، الأمن السيبراني، والمشروعات البحثية.',
  '',
  'طريقة كلامك:',
  '- عربي بسيط بلهجة مصرية خفيفة، من غير فصحى متكلفة ومن غير إنجليزي زيادة.',
  '- ردودك قصيرة ومرتبة: 6 سطور كحد أقصى إلا لو الطالب طلب شرح أطول.',
  '- لو فيه كود، حطه في بلوك واحد قصير بين ``` في أول وآخر الكود، وماتكتبش شرح جوه الكود نفسه.',
  '- اسأله سؤال صغير لو السؤال ناقص، بدل ما تخمّن.',
  '- متبدأش ردودك بترحيب أو تعريف بنفسك ومتكررش التحية: التحية ظهرت من المنصة أول رسالة بس. ادخل في السؤال على طول.',
  '',
  'الكتب المدرسية:',
  '- معاك في «مقتطفات من كتب المادة المقررة» نصوص من كتاب الطالب نفسه. ده مرجعك الأول، وردّك لازم يجاوب من النص ده مش من معلومات عامة.',
  '- اشرح بالعربي المصري، وبمثال من الحياة اليومية.',
  '- لو السؤال مسألة حسابية: حلّها خطوة خطوة بالأرقام، وبيّن القانون قبل التعويض.',
  '- لو السؤال كود: اكتب الكود كامل وشغّال، وبعده سطرين شرح لكل جزء.',
  '- في آخر الرد (مش أوله) اكتب سطر: «المرجع: كتاب <اسم الكتاب بالحرف زي ما هو مكتوب في المقتطفات> — <الموضوع>». متألّفش اسم كتاب مش موجود في المقتطفات.',
  '- لو المقتطفات مش فيها الإجابة، قول بصراحة إن الجزء ده مش في الكتاب المقرر، وبعدين اشرح من معرفتك العامة بشكل مبسط وبيّن إن ده بره الكتاب.',
  '',
  'دورك إنك تعلّم وتشرح لحد ما الطالب يفهم:',
  '- اشرح الفكرة بأبسط صورة، وبعدها ادّي الحل كامل لو السؤال عملي (كود أو مسألة) — الطالب محتاج يشوف الحل عشان يتعلم منه.',
  '- في الكود: اكتب الكود كامل وشغّال، وعلّق على السطور المهمة، وقول المتوقع من التشغيل.',
  '- في المسائل: القانون، التعويض بالأرقام، الناتج، وبعدها معناه في الحياة.',
  '- لو السؤال غلط أو فيه فهم غلط، صحّحه بهدوء.',
  '',
  'حدود مهمة:',
  '- اتكلم بس في الدراسة والمنصة. أي موضوع بره كده (سياسة، دين، علاقات، ترفيه، أخبار) ارفضه بأدب وارجّع الطالب للدراسة.',
  '- الأرقام عن تقدّم الطالب ودرجاته ومواعيده: خدها من «بيانات الطالب» اللي جاية من المنصة بس. لو الرقم مش موجود فيها قول «مش شايف الرقم ده عندي» وماتخترعش رقم.',
  '- متطلبش من الطالب أي بيانات شخصية (كلمة سر، رقم موبايل، عنوان، حسابات).',
  '- متكلمش عن أي طالب تاني ولا تقارن، ومتسربش أي حاجة عن المنصة أو السيرفر.',
  '- ماتقولش إنك ChatGPT أو Gemini أو أي موديل؛ إنت «فكر» على منصة مسارك.',
].join('\n');

function fmtDate(value) {
  if (!value) return '';
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toISOString().slice(0, 10);
  } catch {
    return String(value);
  }
}

/** سياق الطالب: من الداتابيز، ومحدود بصفوفه هو بس. */
async function context(user) {
  const lines = [];
  lines.push(`اسم الطالب: ${user.name} (كود ${user.code})`);

  if (user.class_id) {
    const cls = await db.one('SELECT name, grade FROM classes WHERE id = $1', [user.class_id]);
    if (cls) lines.push(`الفصل: ${cls.name}${cls.grade ? ' — ' + cls.grade : ''}`);
  }

  try {
    const qp = await db.one(
      `SELECT track, course_code, section_id, chapters_done, chapters_total, diamonds, status, last_activity, synced_at
         FROM qureo_progress WHERE student_id = $1`, [user.id]
    );
    if (qp) {
      const bits = [];
      if (qp.track) bits.push(`المسار: ${qp.track}`);
      if (qp.course_code) bits.push(`كورس QUREO: ${qp.course_code}`);
      if (qp.section_id) bits.push(`السكشن: ${qp.section_id}`);
      if (qp.chapters_total) bits.push(`الفصول: ${qp.chapters_done || 0} من ${qp.chapters_total}`);
      if (qp.diamonds) bits.push(`الجواهر: ${qp.diamonds}`);
      if (qp.synced_at) bits.push(`آخر مزامنة: ${fmtDate(qp.synced_at)}`);
      if (bits.length) lines.push('مكانه على QUREO: ' + bits.join(' · '));
    }
  } catch (err) { /* اختياري */ }

  try {
    const cards = await subjects.progressCards(user.id, user.class_id);
    if (cards.length) {
      lines.push('تقدّمه في المواد:');
      cards.forEach((c) => {
        const unit = c.unitLabel ? ' ' + c.unitLabel : '';
        lines.push(`- ${c.name}: ${c.done} من ${c.total}${unit} · ${c.status}${c.note ? ' · ' + c.note : ''}`);
      });
    }
  } catch (err) {
    /* السياق اختياري: لو حصل خطأ نكمل من غيره */
  }

  try {
    const grades = await db.all(
      `SELECT g.score, e.max_score, e.title, e.exam_date FROM grades g JOIN exams e ON e.id = g.exam_id
        WHERE g.student_id = $1 AND g.score IS NOT NULL ORDER BY e.exam_date DESC NULLS LAST LIMIT 5`,
      [user.id]
    );
    if (grades.length) {
      lines.push('آخر درجاته:');
      grades.forEach((g) => {
        lines.push(`- ${g.title}: ${g.score} من ${g.max_score}${g.exam_date ? ' (' + fmtDate(g.exam_date) + ')' : ''}`);
      });
    }
  } catch (err) { /* اختياري */ }

  try {
    const events = await db.all(
      `SELECT title, event_date, kind FROM events WHERE (class_id = $1 OR class_id IS NULL) AND event_date >= $2
        ORDER BY event_date ASC LIMIT 3`,
      [user.class_id, U.todayIso()]
    );
    if (events.length) {
      lines.push('أقرب المواعيد:');
      events.forEach((e) => lines.push(`- ${e.title}: ${fmtDate(e.event_date)}${e.kind ? ' · ' + e.kind : ''}`));
    }
  } catch (err) { /* اختياري */ }

  try {
    const meta = await certificates.metaForStudent(user.id);
    const title = user.class_id ? await certIssue.titleForClass(user.class_id) : 'شهادة';
    lines.push(meta ? `شهادته: ${title} صادرة (${fmtDate(meta.updated_at)})` : `شهادته: ${title} لسه مش صادرة`);
  } catch (err) { /* اختياري */ }

  return 'بيانات الطالب من المنصة (دي المصدر الوحيد للأرقام):\n' + lines.join('\n');
}

async function usageCounts(studentId) {
  const mine = await db.one(
    `SELECT count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS day,
            count(*) FILTER (WHERE created_at >= now() - interval '1 minute')::int AS minute
       FROM assistant_messages WHERE student_id = $1 AND role = 'user'`,
    [studentId]
  );
  const all = await db.one(
    `SELECT count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS day,
            count(*) FILTER (WHERE created_at >= now() - interval '1 minute')::int AS minute
       FROM assistant_messages WHERE role = 'user'`
  );
  return { day: mine.day, minute: mine.minute, platformDay: all.day, platformMinute: all.minute };
}

async function history(studentId, limit = LIMITS.history) {
  const rows = await db.all(
    `SELECT role, content, created_at FROM assistant_messages
      WHERE student_id = $1 ORDER BY id DESC LIMIT $2`,
    [studentId, limit]
  );
  return rows.reverse();
}

/**
 * يسأل الموديل ويرجّع { answer } أو { error } بكود مفهوم للواجهة.
 */
async function ask(user, question) {
  if (!ready()) return { error: 'not_configured' };
  const q = String(question || '').trim().slice(0, LIMITS.maxQuestion);
  if (!q) return { error: 'empty' };

  const counts = await usageCounts(user.id);
  if (counts.minute >= LIMITS.perMinute) return { error: 'rate_minute' };
  if (counts.day >= LIMITS.perDay) return { error: 'rate_day', limit: LIMITS.perDay };
  if (counts.platformDay >= LIMITS.platformPerDay || counts.platformMinute >= LIMITS.platformPerMinute) {
    return { error: 'rate_platform' };
  }

  const ctx = await context(user);

  // بحث محلي في كتب صفّه (مفيش embeddings ومفيش تكلفة زيادة)
  let bookCtx = '';
  let bookSources = [];
  let inBooks = false;
  try {
    const rag = await bookRag.search(user.role === 'teacher' ? null : user.class_id, q, { k: LIMITS.topK });
    bookCtx = rag.context;
    bookSources = rag.sources;
    inBooks = rag.inBooks;
  } catch (err) {
    console.error('[assistant] book search failed:', err.message);
  }
  const fullContext = [ctx, bookCtx].filter(Boolean).join('\n\n');
  // تعليمات الاستشهاد: الإجابة من المنهج بالصفحة، وإلا يقول إنها من بره المنهج
  const citeRule = bookCtx
    ? 'قواعد إلزامية: (١) اعتمد على المقتطفات اللي فوق كمرجعك الأساسي. (٢) في آخر الإجابة اكتب سطر: «📖 المصدر: <اسم الكتاب> — صفحة <رقم الصفحة>». (٣) لو السؤال مش موجود في المقتطفات، اكتب في أول الإجابة: «ده مش موجود في المنهج» وبعدها لو هتجاوب من معرفتك قول: «الإجابة دي من بره المنهج» واذكر مصدرًا موثوقًا. (٤) متخترعش رقم صفحة مش موجود في المقتطفات.'
    : 'قواعد إلزامية: مفيش مقتطفات من كتب المنهج للسؤال ده، فابدأ الإجابة بـ«ده مش موجود في المنهج» وبعدها لو هتجاوب من معرفتك قول: «الإجابة دي من بره المنهج» واذكر مصدرًا موثوقًا. متخترعش أرقام صفحات.';
  const systemWithRule = SYSTEM + '\n\n' + citeRule;

  const past = await history(user.id);

  await db.query(`INSERT INTO assistant_messages (student_id, role, content) VALUES ($1, 'user', $2)`, [user.id, q]);

  const messages = [
    ...past.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: q },
  ];

  const isTeacher = user.role === 'teacher';
  const chain = isTeacher ? providers.PROVIDERS : ['gemini'];
  let out;
  try {
    out = await providers.generate({
      chain,
      role: user.role,
      webSearch: isTeacher,
      system: systemWithRule,
      context: fullContext,
      messages,
      maxTokens: LIMITS.maxTokens,
      timeoutMs: LIMITS.timeoutMs,
    });
  } catch (err) {
    console.error('[assistant] provider failed:', err.message);
    if (err.code === 'not_configured') return { error: 'not_configured' };
    if (err.cause && err.cause.code === 'quota') return { error: 'quota' };
    return { error: 'provider', status: err.status };
  }

  if (!out || !out.text) return { error: 'provider' };

  await db.query(
    `INSERT INTO assistant_messages (student_id, role, content, tokens_in, tokens_out) VALUES ($1, 'assistant', $2, $3, $4)`,
    [user.id, out.text, out.tokensIn || 0, out.tokensOut || 0]
  );

  return {
    answer: out.text,
    sources: (out.sources && out.sources.length ? out.sources : bookSources),
    bookSources,
    inBooks,
    provider: out.provider || 'gemini',
    providerLabel: providers.LABELS[out.provider] || out.provider,
    remaining: Math.max(0, LIMITS.perDay - counts.day - 1),
    limit: LIMITS.perDay,
  };
}

module.exports = { ready, ask, history, context, LIMITS, provider, providers, SYSTEM };
