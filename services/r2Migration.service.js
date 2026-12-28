const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
const FileAsset = require('../models/fileAsset.model');
const PreviewManifest = require('../models/previewManifest.model');
const User = require('../models/user.model');
const AccountBrand = require('../models/accountBrand.model');
const r2 = require('../utils/r2');
const { getSignedCloudinaryUrl, isCloudinaryConfigured } = require('../utils/cloudinary');
const { resolveStorageProvider } = require('../config/providers');
const { previewProvider } = require('./previewStorage.service');
const { isPublicImage, publicImageUrl } = require('./publicImage.service');
const { processPreviewJob } = require('./filePreviewJob.service');
const { forEachFileAssetBatch } = require('../utils/fileAssetCursor');

/**
 * Copies files from Cloudinary to R2. Nothing is ever deleted from Cloudinary here, and a file is
 * only switched over after its R2 copy has been read back and matched byte for byte.
 */
const BRAND_FIELDS = ['logoUrl', 'faviconUrl', 'loginBackgroundUrl'];

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** An error whose message is safe to show publicly: no file names, ids or addresses. */
function copyError(message) {
  return Object.assign(new Error(message), { publicReason: message });
}

async function downloadFromCloudinary(url) {
  let res = await fetch(url);
  if (!res.ok) {
    // Accounts can block plain PDF/ZIP links; a signed link still works.
    const signed = isCloudinaryConfigured() && getSignedCloudinaryUrl(url, { download: true });
    if (signed) res = await fetch(signed);
  }
  if (!res.ok) throw copyError(`Cloudinary returned HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Profile pictures and branding store the image address on the user or school record itself. */
async function repointImageReferences(fromUrl, toUrl) {
  let changed = 0;
  const users = await User.updateMany({ profilePicture: fromUrl }, { $set: { profilePicture: toUrl } });
  changed += users.modifiedCount;
  for (const field of BRAND_FIELDS) {
    const brands = await AccountBrand.updateMany({ [field]: fromUrl }, { $set: { [field]: toUrl } });
    changed += brands.modifiedCount;
  }
  return changed;
}

async function copyAsset(asset) {
  const url = asset.metadata.providerUrl;
  const source = await downloadFromCloudinary(url);
  const checksum = sha256(source);
  if (asset.checksumSha256 && asset.checksumSha256 !== checksum) {
    throw copyError('Cloudinary file does not match the checksum recorded at upload');
  }
  if (!source.length || (asset.size && asset.size !== source.length)) {
    throw copyError(`Cloudinary file is ${source.length} bytes, expected ${asset.size}`);
  }

  const key = `migrated/${asset._id}${path.extname(asset.originalName || '').toLowerCase()}`;
  await r2.putObject(key, source, { contentType: asset.mimeType });
  if (sha256(await r2.getObjectBuffer(key)) !== checksum) {
    throw copyError('R2 copy does not match the original');
  }

  // The filter skips the switch if the file was deleted or changed while it was being copied.
  const updated = await FileAsset.findOneAndUpdate(
    { _id: asset._id, provider: 'cloudinary', isDeleted: { $ne: true }, 'metadata.providerUrl': url },
    {
      $set: {
        provider: 'r2',
        path: key,
        bucket: r2.r2Bucket(),
        size: source.length,
        checksumSha256: checksum,
        'metadata.cloudinaryOriginalUrl': url,
        'metadata.cloudinaryOriginalPath': asset.path,
      },
      $unset: { 'metadata.providerUrl': '' },
    },
    { returnDocument: 'after', timestamps: false }
  ).lean();
  if (!updated) {
    // During a deploy two servers can copy the same file; keep the object if the other one won.
    const current = await FileAsset.findById(asset._id).select('provider path').lean();
    if (current?.provider !== 'r2' || current.path !== key) await r2.deleteObject(key);
    return { skipped: true };
  }

  const references = isPublicImage(updated)
    ? await repointImageReferences(url, publicImageUrl(updated))
    : 0;

  let previewFailed = false;
  const manifest = await PreviewManifest.findOne({ fileAssetId: asset._id }).lean();
  if (JSON.stringify(manifest || {}).includes('cloudinary.com')) {
    await PreviewManifest.deleteOne({ _id: manifest._id });
    const preview = await processPreviewJob(asset._id);
    previewFailed = preview.status === 'failed';
  }
  return { bytes: source.length, references, previewFailed };
}

async function copyCloudinaryToR2({ apply = false, limit, onProgress = () => {} } = {}) {
  if (apply) {
    if (!r2.isR2Configured()) throw new Error('R2 credentials are missing');
    if (resolveStorageProvider() !== 'r2' || previewProvider() !== 'r2') {
      throw new Error('Set STORAGE_PROVIDER=r2 and PREVIEW_STORAGE=r2 first, so new files stop going to Cloudinary');
    }
  }
  const report = {
    apply,
    found: 0,
    bytesListed: 0,
    copied: 0,
    bytesCopied: 0,
    referencesUpdated: 0,
    changedDuringCopy: 0,
    previewFailures: [],
    failures: [],
  };

  await forEachFileAssetBatch(
    { provider: 'cloudinary', isDeleted: { $ne: true } },
    async (batch) => {
      for (const asset of batch) {
        report.found += 1;
        report.bytesListed += asset.size || 0;
        if (!apply) continue;
        try {
          if (!asset.metadata?.providerUrl) throw copyError('No Cloudinary address recorded');
          const result = await copyAsset(asset);
          if (result.skipped) {
            report.changedDuringCopy += 1;
          } else {
            report.copied += 1;
            report.bytesCopied += result.bytes;
            report.referencesUpdated += result.references;
            if (result.previewFailed) report.previewFailures.push(String(asset._id));
          }
        } catch (err) {
          report.failures.push({
            fileAssetId: String(asset._id),
            name: asset.originalName,
            category: asset.category,
            error: err.message,
            publicReason: err.publicReason || err.name || 'Error',
          });
        }
        onProgress(report);
      }
    },
    { batchSize: 100, limit }
  );
  return report;
}

/** Points copied files back at Cloudinary. The R2 copies stay where they are. */
async function rollbackToCloudinary({ apply = false } = {}) {
  const report = { apply, found: 0, restored: 0 };
  await forEachFileAssetBatch(
    { provider: 'r2', isDeleted: { $ne: true }, 'metadata.cloudinaryOriginalUrl': { $exists: true } },
    async (batch) => {
      for (const asset of batch) {
        report.found += 1;
        if (!apply) continue;
        const url = asset.metadata.cloudinaryOriginalUrl;
        await FileAsset.updateOne(
          { _id: asset._id },
          {
            $set: {
              provider: 'cloudinary',
              path: asset.metadata.cloudinaryOriginalPath,
              bucket: '',
              'metadata.providerUrl': url,
            },
            $unset: { 'metadata.cloudinaryOriginalUrl': '', 'metadata.cloudinaryOriginalPath': '' },
          },
          { timestamps: false }
        );
        if (isPublicImage(asset)) await repointImageReferences(publicImageUrl(asset), url);
        report.restored += 1;
      }
    }
  );
  return report;
}

function collectCloudinaryPaths(value, prefix, found) {
  if (typeof value === 'string') {
    if (value.includes('cloudinary.com')) found.add(prefix);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectCloudinaryPaths(item, `${prefix}[]`, found));
  } else if (value && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'cloudinaryOriginalUrl' || key === 'cloudinaryOriginalPath') continue;
      // Keys that are data rather than field names (ids, typed text) are not repeated in the report.
      const label = /^[A-Za-z_]+$/.test(key) && key.length <= 40 ? key : '*';
      collectCloudinaryPaths(item, prefix ? `${prefix}.${label}` : label, found);
    }
  }
}

/** Every place in the database that still holds a Cloudinary address. */
async function findRemainingCloudinaryLinks() {
  const db = mongoose.connection.db;
  const remaining = {};
  const collections = await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray();
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    for await (const doc of db.collection(name).find({})) {
      const found = new Set();
      collectCloudinaryPaths(doc, '', found);
      for (const field of found) {
        const label = `${name}.${field}${name === 'fileassets' && doc.isDeleted ? ' (deleted file)' : ''}`;
        remaining[label] = (remaining[label] || 0) + 1;
      }
    }
  }
  return remaining;
}

module.exports = { copyCloudinaryToR2, rollbackToCloudinary, findRemainingCloudinaryLinks };
