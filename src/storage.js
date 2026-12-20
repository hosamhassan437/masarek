'use strict';
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

/**
 * تخزين ملفات المشروعات الكبيرة بره قاعدة البيانات.
 *
 * ليه: خطة Neon المجانية مساحتها صغيرة، والملفات الكبيرة (عروض فيها صور،
 * فيديوهات قصيرة) مينفعش تتخزن bytea في القاعدة. بنستخدم أصول Release في
 * المستودع الخاص اللي فيه النسخ الاحتياطية (BACKUP_GH_REPO / BACKUP_GH_TOKEN)
 * — نفس التوكن اللي شغّال، ومفيش حساب جديد ولا فلوس.
 *
 * كل الملفات بتترفع وتتنزّل كـ streams: مفيش ملف كامل بيتحمل في الذاكرة،
 * عشان السيرفر 512 ميجا.
 */

const REPO = String(process.env.PROJECT_GH_REPO || process.env.BACKUP_GH_REPO || 'hosamhassan437/masarek-backups').trim();
const TOKEN = String(process.env.PROJECT_GH_TOKEN || process.env.BACKUP_GH_TOKEN || '').trim();
const TAG = String(process.env.PROJECT_GH_TAG || 'proj-files').trim();
const API = 'https://api.github.com';

function enabled() {
  return !!(TOKEN && REPO);
}

async function gh(pathUrl, options = {}) {
  const url = pathUrl.startsWith('https://') ? pathUrl : API + pathUrl;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'masarek-files',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub ${res.status} ${pathUrl}: ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? null : res.json();
}

let releaseId = null;

/** الـ Release اللي بتتحط فيه الملفات (واحد ثابت للكل). */
async function ensureRelease() {
  if (releaseId) return releaseId;
  try {
    const rel = await gh(`/repos/${REPO}/releases/tags/${encodeURIComponent(TAG)}`);
    if (rel && rel.id) { releaseId = rel.id; return releaseId; }
  } catch (err) {
    if (!/GitHub 404/.test(err.message)) throw err;
  }
  const created = await gh(`/repos/${REPO}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: TAG,
      name: 'ملفات المشروعات',
      body: 'أصول ملفات مشروعات الطلبة — بتترفع من المنصة أوتوماتيك. ماتمسحهاش يدوي.',
      draft: false,
      prerelease: true,
    }),
  });
  releaseId = created.id;
  return releaseId;
}

function safeName(name) {
  return String(name || 'file').replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';
}

/** بيرفع ملف من القرص (stream) ويرجّع بيانات الأصل. */
async function putFile(filePath, displayName, mime) {
  if (!enabled()) throw new Error('التخزين الخارجي مش مضبوط (BACKUP_GH_TOKEN / BACKUP_GH_REPO).');
  const relId = await ensureRelease();
  const stat = await fsp.stat(filePath);
  const assetName = safeName(displayName);
  const url = `https://uploads.github.com/repos/${REPO}/releases/${relId}/assets?name=${encodeURIComponent(assetName)}`;
  const res = await fetch(url, {
    method: 'POST',
    duplex: 'half',
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'Content-Type': mime || 'application/octet-stream',
      'Content-Length': String(stat.size),
      'User-Agent': 'masarek-files',
    },
    body: fs.createReadStream(filePath),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) {
    throw new Error(`رفع الملف للمخزن فشل (${res.status}): ${JSON.stringify(body).slice(0, 160)}`);
  }
  return { assetId: body.id, bytes: body.size, name: body.name };
}

/** ستريم للقراءة من الأصل (بيتنزّل من GitHub ويتبعت للطالب على طول). */
async function openAsset(assetId) {
  if (!enabled()) throw new Error('التخزين الخارجي مش مضبوط.');
  const res = await fetch(`${API}/repos/${REPO}/releases/assets/${assetId}`, {
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/octet-stream',
      'User-Agent': 'masarek-files',
    },
    redirect: 'follow',
  });
  if (!res.ok || !res.body) {
    const t = await res.text().catch(() => '');
    throw new Error(`تنزيل الملف من المخزن فشل (${res.status}): ${t.slice(0, 160)}`);
  }
  return { stream: Readable.fromWeb(res.body), length: Number(res.headers.get('content-length') || 0) };
}

async function assetInfo(assetId) {
  if (!enabled()) throw new Error('التخزين الخارجي مش مضطt.');
  return gh(`/repos/${REPO}/releases/assets/${assetId}`);
}

async function deleteAsset(assetId) {
  if (!enabled() || !assetId) return false;
  await gh(`/repos/${REPO}/releases/assets/${assetId}`, { method: 'DELETE' });
  return true;
}

function tmpRoot() {
  return process.env.PROJECT_TMP_DIR || path.join(os.tmpdir(), 'masarek-uploads');
}

module.exports = { enabled, ensureRelease, putFile, openAsset, assetInfo, deleteAsset, tmpRoot, REPO, TAG };
