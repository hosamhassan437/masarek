'use strict';
const db = require('./db');
const secrets = require('./secrets');

/**
 * طبقة مزوّدين لـ«فكر»: Gemini وOpenAI وAnthropic.
 *
 * - المفاتيح بتتحفظ مشفّرة في جدول assistant_keys (مش في الكود ولا في الريبو)،
 *   ولو مش موجودة في القاعدة بنقراها من متغيرات البيئة كخط تاني.
 * - أي مزود مش متظبط أو بيرجع خطأ أو خلص حدّه: بنجرّب اللي بعده تلقائيًا.
 * - البحث في الويب بيستخدم أدوات المزوّد نفسه (Google Search grounding /
 *   web search)، والمصادر بترجع لينكات تتحط تحت الإجابة.
 */

const PROVIDERS = ['gemini', 'openai', 'anthropic'];

const ENV_KEYS = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

const LABELS = { gemini: 'Gemini', openai: 'ChatGPT', anthropic: 'Claude' };

const cache = { keys: null, at: 0 };
let dbReady = false;
const CACHE_MS = 15000;

function decryptSafe(payload) {
  try { return secrets.decrypt(payload); } catch (e) { return ''; }
}

/** مفاتيح المزوّدين: القاعدة أولًا، وبعدها متغيرات البيئة. */
async function keys() {
  if (cache.keys && Date.now() - cache.at < CACHE_MS) return cache.keys;
  const out = {};
  let rows = [];
  try {
    rows = (await db.query('SELECT provider, key_enc FROM assistant_keys')).rows;
  } catch (e) {
    rows = [];
  }
  rows.forEach((r) => {
    const v = decryptSafe(r.key_enc);
    if (v) { out[r.provider] = v; dbReady = true; }
  });
  PROVIDERS.forEach((p) => {
    if (!out[p]) {
      const env = String(process.env[ENV_KEYS[p]] || '').trim();
      if (env) out[p] = env;
    }
  });
  cache.keys = out;
  cache.at = Date.now();
  return out;
}

function forget() { cache.keys = null; cache.at = 0; }

/** المزوّدون المتاحين فعلًا. */
async function available() {
  const k = await keys();
  return PROVIDERS.filter((p) => !!k[p]);
}

/** هل المزوّد ده جاي من القاعدة (المعلم حطّه) ولا من متغيرات البيئة؟ */
async function sourceOf(provider) {
  try {
    const r = await db.query('SELECT 1 FROM assistant_keys WHERE provider = $1', [provider]);
    if (r.rows.length) return 'db';
  } catch (e) { /* تجاهل */ }
  return process.env[ENV_KEYS[provider]] ? 'env' : '';
}

async function saveKey(provider, rawKey) {
  if (!PROVIDERS.includes(provider)) throw new Error('مزوّد مش معروف.');
  const key = String(rawKey || '').trim();
  if (!key) return false;
  if (!secrets.hasKey()) throw new Error('QUREO_ENC_KEY مش متظبط على السيرفر، مينفعش نحفظ مفتاح مشفّر.');
  const enc = secrets.encrypt(key);
  await db.query(
    `INSERT INTO assistant_keys (provider, key_enc, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (provider) DO UPDATE SET key_enc = EXCLUDED.key_enc, updated_at = now()`,
    [provider, enc]
  );
  forget();
  return true;
}

async function clearKey(provider) {
  await db.query('DELETE FROM assistant_keys WHERE provider = $1', [provider]);
  forget();
}

async function masked() {
  const k = await keys();
  const out = {};
  for (const p of PROVIDERS) {
    const v = k[p] || '';
    out[p] = v ? { set: true, last4: v.slice(-4), source: await sourceOf(p) } : { set: false };
  }
  return out;
}

async function noteUsage(provider, role, tokensIn, tokensOut) {
  try {
    await db.query(
      `INSERT INTO assistant_usage (provider, role, tokens_in, tokens_out) VALUES ($1, $2, $3, $4)`,
      [provider, role || 'student', tokensIn || 0, tokensOut || 0]
    );
  } catch (e) { /* العداد مش حرج */ }
}

async function usageToday() {
  const r = await db.query(
    `SELECT provider, count(*)::int AS calls, COALESCE(sum(tokens_in), 0)::int AS tokens_in,
            COALESCE(sum(tokens_out), 0)::int AS tokens_out
       FROM assistant_usage
      WHERE created_at >= date_trunc('day', now())
      GROUP BY provider`
  );
  const out = {};
  PROVIDERS.forEach((p) => { out[p] = { calls: 0, tokensIn: 0, tokensOut: 0 }; });
  r.rows.forEach((row) => {
    out[row.provider] = { calls: row.calls, tokensIn: row.tokens_in, tokensOut: row.tokens_out };
  });
  return out;
}

/* ------------------------------ المزوّدون ------------------------------ */

function systemText(system, context) {
  return [system, context].filter(Boolean).join('\n\n');
}

function geminiModels() {
  const raw = String(process.env.ASSISTANT_MODELS || process.env.ASSISTANT_MODEL || '').trim();
  const list = raw ? raw.split(',').map((x) => x.trim()).filter(Boolean) : [];
  return list.length ? list : ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash'];
}

async function callGeminiModel({ key, model, system, context, messages, maxTokens, timeoutMs, webSearch }) {
  const base = String(process.env.ASSISTANT_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const body = {
    systemInstruction: { parts: [{ text: systemText(system, context) }] },
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content || '') }] })),
    generationConfig: { maxOutputTokens: maxTokens, temperature: 0.4 },
  };
  if (webSearch) body.tools = [{ google_search: {} }];
  const send = (payload) => fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let res = await send(body);
  // 429 (خلص الحد) أو 5xx: محاولة تانية واحدة بعد وقفة قصيرة
  if (!res.ok && (res.status === 429 || res.status >= 500)) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await send(body);
  }
  // بعض الموديلات مش بتدعم أداة بحث جوجل، أو البحث نفسه خلص حدّه (429): بنعيد من غير الأداة
  // بدل ما الطلب يفشل — الإجابة بتيجي من غير مصادر بس المستخدم يلاقي رد.
  if (!res.ok && body.tools && (res.status === 400 || res.status === 429)) {
    const first = await res.text().catch(() => '');
    {
      delete body.tools;
      res = await send(body);
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`gemini ${model} ${res.status}: ${detail.slice(0, 160)}`);
      err.status = res.status;
      err.model = model;
      if (res.status === 429) err.code = 'quota';
      throw err;
    }
  } else if (!res.ok && body.tools) {
    const first = await res.text().catch(() => '');
    {
      const err = new Error(`gemini ${model} ${res.status}: ${first.slice(0, 160)}`);
      err.status = res.status;
      err.model = model;
      throw err;
    }
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`gemini ${model} ${res.status}: ${detail.slice(0, 160)}`);
    err.status = res.status;
    err.model = model;
    if (res.status === 429) err.code = 'quota';
    throw err;
  }
  const data = await res.json();
  const cand = (data.candidates && data.candidates[0]) || {};
  const parts = (cand.content && cand.content.parts) || [];
  const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('').trim();
  const sources = [];
  const meta = cand.groundingMetadata || {};
  (meta.groundingChunks || []).forEach((c) => {
    const w = c.web || {};
    if (w.uri) sources.push({ title: w.title || w.uri, url: w.uri });
  });
  const usage = data.usageMetadata || {};
  return { text, sources, tokensIn: Number(usage.promptTokenCount) || 0, tokensOut: Number(usage.candidatesTokenCount) || 0, model };
}

/** بيلف على موديلات Gemini بالترتيب: لو موديل خلص حدّه (429) أو مش موجود (404) بيجرّب اللي بعده بنفس المفتاح. */
async function callGemini(opts) {
  const models = opts.model ? [opts.model] : geminiModels();
  const attempts = [];
  let lastErr = null;
  for (const model of models) {
    try {
      const out = await callGeminiModel({ ...opts, model });
      if (!out.text) throw Object.assign(new Error(`gemini ${model}: رد فاضي`), { status: 0, model });
      if (attempts.length) console.error('[assistant] gemini switched to model:', model);
      return { ...out, attempts };
    } catch (e) {
      attempts.push({ model, status: e.status || 0, error: String(e.message || '').slice(0, 140) });
      console.error(`[assistant] gemini model ${model} failed:`, e.message);
      lastErr = e;
    }
  }
  const err = new Error((lastErr && lastErr.message) || 'gemini failed');
  err.status = (lastErr && lastErr.status) || 0;
  err.code = attempts.length && attempts.every((a) => a.status === 429) ? 'quota' : 'provider';
  err.attempts = attempts;
  throw err;
}

async function callOpenai({ key, system, context, messages, maxTokens, timeoutMs, webSearch }) {
  const model = String(process.env.OPENAI_MODEL || 'gpt-4.1-mini').trim();
  const input = [{ role: 'system', content: [{ type: 'input_text', text: systemText(system, context) }] }]
    .concat(messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: [{ type: 'input_text', text: String(m.content || '') }] })));
  const body = { model, input, max_output_tokens: maxTokens };
  if (webSearch) body.tools = [{ type: 'web_search' }];
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`openai ${res.status}: ${detail.slice(0, 160)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  let text = '';
  const sources = [];
  (data.output || []).forEach((item) => {
    if (item.type !== 'message') return;
    (item.content || []).forEach((c) => {
      if (c.type === 'output_text' || c.type === 'text') {
        text += c.text || '';
        (c.annotations || []).forEach((a) => {
          if (a.type === 'url_citation' && a.url) sources.push({ title: a.title || a.url, url: a.url });
        });
      }
    });
  });
  const usage = data.usage || {};
  return { text: text.trim(), sources, tokensIn: Number(usage.input_tokens) || 0, tokensOut: Number(usage.output_tokens) || 0 };
}

async function callAnthropic({ key, system, context, messages, maxTokens, timeoutMs, webSearch }) {
  const model = String(process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest').trim();
  const body = {
    model,
    max_tokens: maxTokens,
    system: systemText(system, context),
    messages: messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
  };
  if (webSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }];
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`anthropic ${res.status}: ${detail.slice(0, 160)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
  const sources = [];
  (data.content || []).forEach((c) => {
    (c.citations || []).forEach((cit) => {
      if (cit.url) sources.push({ title: cit.title || cit.url, url: cit.url });
    });
  });
  const usage = data.usage || {};
  return { text, sources, tokensIn: Number(usage.input_tokens) || 0, tokensOut: Number(usage.output_tokens) || 0 };
}

const CALLS = { gemini: callGemini, openai: callOpenai, anthropic: callAnthropic };

/**
 * يجرّب المزوّدين بالترتيب ويرجّع أول رد ناجح.
 * @returns {Promise<{text, sources, provider, tokensIn, tokensOut}>}
 */
async function generate({ chain, system, context, messages, maxTokens = 350, timeoutMs = 30000, webSearch = false, role = 'student' }) {
  const k = await keys();
  const order = (chain && chain.length ? chain : PROVIDERS).filter((p) => !!k[p]);
  if (!order.length) {
    const err = new Error('مفيش مزوّد متظبط.');
    err.code = 'not_configured';
    throw err;
  }
  let lastErr = null;
  for (const p of order) {
    try {
      const out = await CALLS[p]({ key: k[p], system, context, messages, maxTokens, timeoutMs, webSearch });
      if (!out || !out.text) throw new Error(`${p}: رد فاضي`);
      await noteUsage(p, role, out.tokensIn, out.tokensOut);
      return { ...out, provider: p };
    } catch (e) {
      lastErr = e;
      console.error(`[assistant] ${p} failed:`, e.message);
    }
  }
  const err = new Error('كل المزوّدين فشلوا.');
  err.code = 'all_failed';
  err.cause = lastErr;
  throw err;
}

function embeddingModels() {
  const raw = String(process.env.ASSISTANT_EMBEDDING_MODELS || '').trim();
  const list = raw ? raw.split(',').map((x) => x.trim()).filter(Boolean) : [];
  return list.length ? list : ['gemini-embedding-001', 'text-embedding-004', 'gemini-embedding-exp-03-07'];
}

/** اختبار موديل embeddings: بيرجّع البُعد (dim) وكود الحالة. */
async function testEmbedding({ key, model, timeoutMs = 15000 }) {
  const base = String(process.env.ASSISTANT_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const res = await fetch(`${base}/models/${encodeURIComponent(model)}:embedContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ model: `models/${model}`, content: { parts: [{ text: 'اختبار تضمين عربي' }] } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`embed ${model} ${res.status}: ${detail.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const dim = Number((data.embedding && data.embedding.values && data.embedding.values.length) || 0);
  return { dim };
}

/** تضمين دفعة نصوص مرة واحدة (batchEmbedContents) — أسرع وأقل طلبات. */
async function embedTexts({ model, texts, dim = 768, timeoutMs = 60000 }) {
  const base = String(process.env.ASSISTANT_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const key = (await keys()).gemini;
  if (!key) throw Object.assign(new Error('مفيش مفتاح Gemini'), { status: 0 });
  const requests = texts.map((t) => {
    const r = { model: `models/${model}`, content: { parts: [{ text: String(t || '').slice(0, 8000) }] } };
    if (dim) r.outputDimensionality = dim;
    return r;
  });
  const res = await fetch(`${base}/models/${encodeURIComponent(model)}:batchEmbedContents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`batch embed ${res.status}: ${detail.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return (data.embeddings || []).map((e) => e.values || []);
}

/** تضمين نص واحد (لمحرك بحث الكتب). */
async function embedText({ model, text, dim = 768, timeoutMs = 20000 }) {
  const base = String(process.env.ASSISTANT_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const key = (await keys()).gemini;
  if (!key) throw Object.assign(new Error('مفيش مفتاح Gemini'), { status: 0 });
  const body = { model: `models/${model}`, content: { parts: [{ text: String(text || '').slice(0, 8000) }] } };
  if (dim) body.outputDimensionality = dim;
  const res = await fetch(`${base}/models/${encodeURIComponent(model)}:embedContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`embed ${model} ${res.status}: ${detail.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const values = (data.embedding && data.embedding.values) || [];
  if (!values.length) throw new Error('embedding فاضي');
  return values;
}

/**
 * تشخيص حقيقي: بيبعت طلب صغير جدًا لكل مزوّد (ولكل موديل Gemini) وبيرجّع كود الحالة.
 * مستخدم في زرار «اختبار الاتصال» في /admin/assistant.
 */
async function diagnose() {
  const k = await keys();
  const out = [];
  for (const p of PROVIDERS) {
    const entry = { provider: p, label: LABELS[p], configured: !!k[p], ok: false, status: 0, model: '', ms: 0, models: [] };
    if (!k[p]) { entry.error = 'مفيش مفتاح متظبط'; out.push(entry); continue; }
    const t0 = Date.now();
    if (p === 'gemini') {
      // أول حاجة: نجيب قائمة الموديلات المتاحة فعلًا بالمفتاح ده
      try {
        const base = String(process.env.ASSISTANT_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
        const lr = await fetch(`${base}/models?pageSize=100`, { headers: { 'x-goog-api-key': k[p] }, signal: AbortSignal.timeout(12000) });
        if (lr.ok) {
          const ld = await lr.json();
          entry.available = (ld.models || [])
            .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
            .map((m) => String(m.name || '').replace(/^models\//, ''))
            .filter(Boolean);
        } else {
          entry.listStatus = lr.status;
        }
      } catch (e) {
        entry.listStatus = 0;
      }
      entry.embeddings = [];
      for (const em of embeddingModels()) {
        const et = Date.now();
        try {
          const r = await testEmbedding({ key: k[p], model: em });
          entry.embeddings.push({ model: em, ok: true, status: 200, dim: r.dim, ms: Date.now() - et });
        } catch (e) {
          entry.embeddings.push({ model: em, ok: false, status: e.status || 0, ms: Date.now() - et, error: String(e.message || '').slice(0, 100) });
        }
      }
      for (const model of geminiModels()) {
        const mt = Date.now();
        try {
          const r = await callGeminiModel({
            key: k[p], model, system: 'اختبار اتصال قصير.', context: '',
            messages: [{ role: 'user', content: 'قل: تمام' }], maxTokens: 16, timeoutMs: 15000, webSearch: false,
          });
          entry.models.push({ model, ok: true, status: 200, ms: Date.now() - mt, text: (r.text || '').slice(0, 40) });
          if (!entry.ok) { entry.ok = true; entry.status = 200; entry.model = model; }
        } catch (e) {
          entry.models.push({ model, ok: false, status: e.status || 0, ms: Date.now() - mt, error: String(e.message || '').slice(0, 120) });
          if (!entry.status) entry.status = e.status || 0;
        }
      }
    } else {
      try {
        const call = CALLS[p];
        const r = await call({
          key: k[p], system: 'اختبار اتصال قصير.', context: '',
          messages: [{ role: 'user', content: 'قل: تمام' }], maxTokens: 16, timeoutMs: 15000, webSearch: false,
        });
        entry.ok = !!(r && r.text);
        entry.status = entry.ok ? 200 : 0;
        entry.model = r && r.model ? r.model : '';
        entry.ms = Date.now() - t0;
      } catch (e) {
        entry.status = e.status || 0;
        entry.error = String(e.message || '').slice(0, 120);
        entry.ms = Date.now() - t0;
      }
    }
    if (!entry.ms) entry.ms = Date.now() - t0;
    out.push(entry);
  }
  return out;
}

function readySync() {
  return dbReady || PROVIDERS.some((p) => !!String(process.env[ENV_KEYS[p]] || '').trim());
}

module.exports = {
  PROVIDERS, LABELS, readySync, keys, available, masked, saveKey, clearKey, forget,
  generate, embedText, embedTexts, diagnose, geminiModels, embeddingModels, testEmbedding, usageToday, noteUsage, sourceOf,
};
