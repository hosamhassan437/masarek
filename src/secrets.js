'use strict';
const crypto = require('crypto');

/**
 * تشفير أسرار QUREO (كود/كلمة سر كل طالب) بمفتاح من متغير بيئة QUREO_ENC_KEY.
 * AES-256-GCM، والمفتاح بيتبني من النص بـ scrypt (فأي نص طويل عشوائي ينفع).
 * لو المتغير مش موجود، مفيش تشفير ولا فك تشفير: النظام بيقول للك إن المفتاح ناقص
 * بدل ما يخزّن كلمة سر نص عادي.
 */

const PREFIX = 'v1';

function envKey() {
  const raw = String(process.env.QUREO_ENC_KEY || '').trim();
  if (!raw) return null;
  return crypto.scryptSync(raw, 'masarek-qureo-v1', 32);
}

function hasKey() {
  return !!envKey();
}

function encrypt(plain) {
  const key = envKey();
  if (!key) throw new Error('QUREO_ENC_KEY مش متظبط.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':');
}

function decrypt(payload) {
  const key = envKey();
  if (!key) throw new Error('QUREO_ENC_KEY مش متظبط.');
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error('صيغة السر مش معروفة.');
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ct = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

module.exports = { hasKey, encrypt, decrypt };
