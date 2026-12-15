'use strict';

/**
 * مزوّد واحد صغير للمساعد «فكر» — Google Gemini (Free tier).
 *
 * كل حاجة خاصة بالمزوّد هنا بس: الاسم، العنوان، شكل الطلب، وشكل الرد.
 * لو حبينا نغيّره (OpenAI/Anthropic) بيتغيّر الملف ده لوحده.
 *
 * المفتاح: GEMINI_API_KEY (من Google AI Studio، من غير كارت).
 */

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const key = () => String(process.env.GEMINI_API_KEY || '').trim();
const model = () => String(process.env.ASSISTANT_MODEL || DEFAULT_MODEL).trim();
const base = () => String(process.env.ASSISTANT_API_BASE || DEFAULT_BASE).trim().replace(/\/+$/, '');

function ready() {
  return !!key();
}

/** ترجمة المحادثة لشكل Gemini: أدوار user / model بس. */
function toContents(messages) {
  return messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }],
  }));
}

/**
 * @returns {Promise<{text:string, tokensIn:number, tokensOut:number}>}
 */
async function generate({ system, context, messages, maxTokens = 350, temperature = 0.4, timeoutMs = 30000 }) {
  if (!ready()) throw new Error('GEMINI_API_KEY مش متظبط.');

  const url = `${base()}/models/${encodeURIComponent(model())}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: [system, context].filter(Boolean).join('\n\n') }] },
    contents: toContents(messages),
    generationConfig: { maxOutputTokens: maxTokens, temperature },
  };

  // المحاولة مرتين: النسخة المجانية ساعات بترجع 429/503 لحظيًا، ومش عايزين
  // الطالب يشوف «حصل خطأ» بسبب ازدحام لحظي.
  let res;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 1200)); continue; }
      throw e;
    }
    if (res.ok) break;
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    const detail = await res.text().catch(() => '');
    const err = new Error(`gemini ${res.status}: ${detail.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const candidate = data && data.candidates && data.candidates[0];
  const parts = (candidate && candidate.content && candidate.content.parts) || [];
  const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('').trim();
  const usage = data.usageMetadata || {};

  return {
    text,
    tokensIn: Number(usage.promptTokenCount) || 0,
    tokensOut: Number(usage.candidatesTokenCount) || 0,
  };
}

module.exports = { ready, generate, model, DEFAULT_MODEL };
