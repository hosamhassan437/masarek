'use strict';
/**
 * تجربة إجابة «فكر» من غير ما تتسجل في محادثة الطالب.
 * الاستخدام: DATABASE_URL=... GEMINI_API_KEY=... node scripts/test-book-answer.js S2-04 "السؤال"
 */
const db = require('../src/db');
const assistant = require('../src/assistant');
const bookSearch = require('../src/book-search');

(async () => {
  const code = process.argv[2];
  const question = process.argv.slice(3).join(' ');
  const user = await db.one('SELECT id, name, code, class_id FROM users WHERE code = $1', [code]);
  if (!user) { console.error('الطالب مش موجود'); process.exit(1); }

  const chunks = await bookSearch.search(user.class_id, question, assistant.LIMITS.topK);
  console.log(`— ${user.name} (${user.code}) · فصل ${user.class_id} · ${chunks.length} مقطع`);
  chunks.forEach((c, i) => console.log(`   [${i + 1}] ${c.book_title.slice(0, 45)} · ${c.heading.slice(0, 50)}`));

  const ctx = [await assistant.context(user), bookSearch.asContext(chunks)].filter(Boolean).join('\n\n');
  const out = await assistant.provider.generate({
    system: assistant.SYSTEM, context: ctx,
    messages: [{ role: 'user', content: question }],
    maxTokens: 500, timeoutMs: 45000,
  });
  console.log('\n=== السؤال:', question);
  console.log('\n=== إجابة فكر:\n' + out.text);
  console.log(`\n(tokens in ${out.tokensIn} / out ${out.tokensOut} · context ${ctx.length} حرف)`);
  await db.end();
})().catch(async (e) => { console.error('فشل:', e.message); try { await db.end(); } catch (x) {} process.exit(1); });
