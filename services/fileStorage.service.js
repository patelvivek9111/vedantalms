const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const { getStorageService } = require('./storage');
const r2 = require('../utils/r2');
const { isCloudinaryConfigured, getSignedCloudinaryUrl, getPrivateDownloadUrl } = require('../utils/cloudinary');
const { CloudStorageAdapter } = require('../adapters/storage/cloudStorageAdapter');
const { paths, isPathInside } = require('../config/paths');

/**
 * Academic blob storage — all HTTP uploads route through here (Phase U4).
 */
async function storeMulterFile(file, options = {}) {
  const storage = getStorageService();
  const category = options.category || 'temporary';
  const courseId = options.courseId ? String(options.courseId) : 'global';
  const assetId = options.assetId || crypto.randomBytes(12).toString('hex');
  const ext = path.extname(file.originalname || '') || '';
  const { getTenantRootAccountId } = require('../utils/tenantContext');
  const rootPrefix = options.rootAccountId || getTenantRootAccountId() || 'shared';
  const storageKey =
    category === 'profile'
      ? `${rootPrefix}/public/profile/${assetId}${ext}`
      : `${rootPrefix}/academic/${courseId}/${category}/${assetId}${ext}`;

  const folder = options.cloudinaryFolder || `lms/${rootPrefix}/academic/${category}`;
  const uploadResult = await storage.uploads.uploadFile(file, {
    folder,
    resource_type: options.resourceType || 'auto',
    relativePath: storageKey,
  });

  return {
    storageKey,
    provider: uploadResult.provider || storage.provider,
    bucket: uploadResult.bucket || options.bucket || '',
    path: uploadResult.path || storageKey,
    size: file.size || uploadResult.metadata?.bytes || 0,
    providerUrl: uploadResult.url || null,
    rootAccountId: rootPrefix !== 'shared' ? rootPrefix : null,
  };
}

/** Cloudinary accounts can refuse PDFs at their plain address, so fall back to addresses signed with our keys. */
async function readCloudinaryContent(fileAsset) {
  const url = fileAsset.metadata.providerUrl;
  const addresses = [() => url];
  if (isCloudinaryConfigured()) {
    addresses.push(() => getSignedCloudinaryUrl(url, { fileName: fileAsset.originalName }), () => getPrivateDownloadUrl(url));
  }
  for (const address of addresses) {
    const target = address();
    const res = target && (await fetch(target).catch(() => null));
    if (res?.ok) return Buffer.from(await res.arrayBuffer());
  }
  throw new Error('This file could not be fetched from storage');
}

async function readStoredContent(fileAsset) {
  if (fileAsset.provider === 'r2') return r2.getObjectBuffer(fileAsset.path);
  const storage = getStorageService();
  if (fileAsset.provider === 'cloudinary' && fileAsset.metadata?.providerUrl) {
    return readCloudinaryContent(fileAsset);
  }

  const relative = fileAsset.storageKey || fileAsset.path;
  const localPath = path.join(paths.uploads, relative.replace(/^\/uploads\//, ''));
  const resolved = path.resolve(localPath);
  if (!isPathInside(paths.uploads, resolved)) {
    throw new Error('Invalid storage path');
  }
  if (!fs.existsSync(resolved)) {
    const legacy = path.resolve(paths.uploads, String(fileAsset.path || '').replace(/^\/uploads\//, ''));
    if (fs.existsSync(legacy) && isPathInside(paths.uploads, legacy)) {
      return fs.readFileSync(legacy);
    }
    throw new Error('File not found on disk');
  }
  return fs.readFileSync(resolved);
}

/** Where a file is on this machine; null when it is in object storage or missing. */
function localPathForAsset(fileAsset) {
  if (fileAsset.provider === 'r2') return null;
  const inUploads = (stored) => path.join(paths.uploads, String(stored || '').replace(/^\/uploads\//, ''));
  const candidates = [inUploads(fileAsset.storageKey || fileAsset.path), inUploads(fileAsset.path)];
  return candidates.find((p) => isPathInside(paths.uploads, p) && fs.existsSync(p)) || null;
}

/** Stream for files on this machine; null when the file is in object storage or missing. */
function createReadStreamForAsset(fileAsset) {
  const localPath = localPathForAsset(fileAsset);
  return localPath ? fs.createReadStream(localPath) : null;
}

async function deleteStoredBlob(fileAsset) {
  if (fileAsset.provider === 'r2') {
    await r2.deleteObject(fileAsset.path);
    // A file copied over from Cloudinary still has its original there until that account is closed.
    const original = fileAsset.metadata?.cloudinaryOriginalUrl;
    if (original && isCloudinaryConfigured()) {
      await new CloudStorageAdapter().deleteByUrl(original).catch((err) => {
        console.error('Error deleting Cloudinary original:', err.message);
      });
    }
    return;
  }
  const storage = getStorageService();
  if (fileAsset.provider === 'cloudinary') {
    const url = fileAsset.metadata?.providerUrl;
    if (url) await storage.uploads.deleteByUrl(url);
    return;
  }
  // Only the path: a stream opened here could fail after the file is gone and crash the server.
  const localPath = localPathForAsset(fileAsset);
  if (!localPath) return;
  try {
    await fs.promises.unlink(localPath);
  } catch {
    /* ignore */
  }
}

module.exports = {
  storeMulterFile,
  readStoredContent,
  createReadStreamForAsset,
  deleteStoredBlob,
};
