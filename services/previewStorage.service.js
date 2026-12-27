const fs = require('fs');
const path = require('path');
const {
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
  deletePreviewFolder,
} = require('../utils/cloudinary');
const r2 = require('../utils/r2');
const { resolveStorageProvider } = require('../config/providers');
const { paths, isPathInside } = require('../config/paths');

/** Manifest references to R2 objects are stored as r2:<key>. */
const R2_REF_PREFIX = 'r2:';
const PREVIEW_DIR = path.join(paths.uploads, '_previews');

function ensurePreviewDir() {
  if (!fs.existsSync(PREVIEW_DIR)) fs.mkdirSync(PREVIEW_DIR, { recursive: true });
}

/**
 * auto → same object storage as uploads; cloudinary | r2 → that one when configured; local → disk only.
 * Production uses cloud previews so all API replicas share cache.
 */
function previewProvider() {
  const mode = (process.env.PREVIEW_STORAGE || 'auto').toLowerCase();
  if (mode === 'local') return 'local';
  if (mode === 'r2' || (mode !== 'cloudinary' && resolveStorageProvider() === 'r2')) {
    return r2.isR2Configured() ? 'r2' : 'local';
  }
  return isCloudinaryConfigured() ? 'cloudinary' : 'local';
}

function useCloudPreviewStorage() {
  return previewProvider() !== 'local';
}

function r2PreviewPrefix(assetId) {
  return `previews/${assetId}/`;
}

function isRemotePreviewRef(ref) {
  return typeof ref === 'string' && /^https?:\/\//i.test(ref);
}

async function storePreviewArtifact({ assetId, suffix, buffer, resourceType = 'auto', contentType }) {
  const provider = previewProvider();
  if (provider === 'r2') {
    const key = `${r2PreviewPrefix(assetId)}${suffix}`;
    await r2.putObject(key, buffer, { contentType });
    return `${R2_REF_PREFIX}${key}`;
  }
  if (provider === 'cloudinary') {
    const result = await uploadBufferToCloudinary(buffer, {
      folder: `lms/previews/${assetId}`,
      public_id: suffix,
      resource_type: resourceType,
      overwrite: true,
    });
    return result.url;
  }

  ensurePreviewDir();
  const localPath = path.join(PREVIEW_DIR, `${assetId}-${suffix}`);
  fs.writeFileSync(localPath, buffer);
  return localPath;
}

async function storePreviewJson({ assetId, suffix, data }) {
  const payload = Buffer.from(JSON.stringify(data));
  return storePreviewArtifact({
    assetId,
    suffix,
    buffer: payload,
    resourceType: 'raw',
    contentType: 'application/json',
  });
}

async function storePreviewText({ assetId, suffix, text }) {
  return storePreviewArtifact({
    assetId,
    suffix,
    buffer: Buffer.from(String(text).slice(0, 100000), 'utf8'),
    resourceType: 'raw',
    contentType: 'text/plain; charset=utf-8',
  });
}

async function invalidatePreviewCache(fileAssetId) {
  const prefix = String(fileAssetId);

  if (fs.existsSync(PREVIEW_DIR)) {
    for (const name of fs.readdirSync(PREVIEW_DIR)) {
      if (name.startsWith(prefix)) {
        try {
          fs.unlinkSync(path.join(PREVIEW_DIR, name));
        } catch {
          /* ignore */
        }
      }
    }
  }

  if (useCloudPreviewStorage()) {
    // Clear both: a file's previews may predate a change of storage provider.
    await deletePreviewFolder(fileAssetId);
    if (r2.isR2Configured()) await r2.deletePrefix(r2PreviewPrefix(prefix));
  }
}

function resolveSecurePreviewRef(manifest, kind = 'thumbnail') {
  if (!manifest) return null;
  const ref =
    kind === 'pdf' || kind === 'content'
      ? manifest.previewPath
      : manifest.thumbnailPath || manifest.previewPath || manifest.posterPath;
  if (!ref) return null;

  if (ref.startsWith(R2_REF_PREFIX)) {
    return { type: 'r2', key: ref.slice(R2_REF_PREFIX.length) };
  }

  if (isRemotePreviewRef(ref)) {
    return { type: 'remote', url: ref };
  }

  if (!fs.existsSync(ref)) return null;
  const resolved = path.resolve(ref);
  if (!isPathInside(paths.uploads, resolved)) return null;
  return { type: 'local', path: ref };
}

module.exports = {
  PREVIEW_DIR,
  ensurePreviewDir,
  previewProvider,
  useCloudPreviewStorage,
  r2PreviewPrefix,
  storePreviewArtifact,
  storePreviewJson,
  storePreviewText,
  invalidatePreviewCache,
  resolveSecurePreviewRef,
  isRemotePreviewRef,
};
