const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
const FileAsset = require('../models/fileAsset.model');
const PreviewManifest = require('../models/previewManifest.model');
const User = require('../models/user.model');
const AccountBrand = require('../models/accountBrand.model');
const Submission = require('../models/Submission');
const Assignment = require('../models/Assignment');
const r2 = require('../utils/r2');
const {
  cloudinary,
  extractPublicId,
  getSignedCloudinaryUrl,
  inferResourceTypeFromUrl,
  isCloudinaryConfigured,
} = require('../utils/cloudinary');
const { inferMimeFromName } = require('../utils/fileBlobUtils');
const { resolveStorageProvider } = require('../config/providers');
const { previewProvider } = require('./previewStorage.service');
const { resolveCourseForAssignment } = require('./fileLifecycle.service');
const { buildDownloadPath } = require('./fileAsset.service');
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

/** Links typed or saved by people are only followed when they really lead to Cloudinary. */
function isCloudinaryFileUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

/** The account's own download address, which works even when plain links are blocked. */
function accountDownloadUrl(url) {
  const publicId = extractPublicId(url);
  if (!publicId) return null;
  const resourceType = inferResourceTypeFromUrl(url);
  const extension = path.extname(new URL(url).pathname);
  // Raw files keep their extension as part of the id; images and videos do not.
  const isRaw = resourceType === 'raw';
  return cloudinary.utils.private_download_url(
    decodeURIComponent(isRaw ? `${publicId}${extension}` : publicId),
    isRaw ? '' : extension.slice(1),
    { resource_type: resourceType, type: 'upload' }
  );
}

async function downloadFromCloudinary(url) {
  if (!isCloudinaryFileUrl(url)) throw copyError('Not a Cloudinary file address');
  let res = await fetch(url);
  if (!res.ok && isCloudinaryConfigured()) {
    // Accounts can block plain PDF/ZIP links; signed links still work.
    for (const makeUrl of [() => getSignedCloudinaryUrl(url, { download: true }), () => accountDownloadUrl(url)]) {
      const signed = makeUrl();
      if (signed) res = await fetch(signed);
      if (res.ok) break;
    }
  }
  if (!res.ok) throw copyError(`Cloudinary returned HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Uploads to R2 and reads the object back to prove it is identical. */
async function putVerified(key, source, contentType) {
  const checksum = sha256(source);
  await r2.putObject(key, source, { contentType });
  if (sha256(await r2.getObjectBuffer(key)) !== checksum) {
    throw copyError('R2 copy does not match the original');
  }
  return checksum;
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
  await putVerified(key, source, asset.mimeType);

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

function fileNameFromUrl(url) {
  const name = path.posix.basename(new URL(url).pathname);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * Older records hold a bare Cloudinary address with no file record behind it. Each entry says who
 * may open the file and how to point the record at its new copy.
 */
async function findLegacyLinks() {
  const links = [];
  const holdsCloudinary = /cloudinary\.com/;

  const users = await User.collection.find({ profilePicture: holdsCloudinary }).toArray();
  for (const user of users) {
    // Still waiting for its own file record to be copied, which also updates this link.
    const pending = await FileAsset.exists({
      provider: 'cloudinary',
      isDeleted: { $ne: true },
      'metadata.providerUrl': user.profilePicture,
    });
    if (pending) continue;
    links.push({
      url: user.profilePicture,
      ownerId: user._id,
      fields: {
        category: 'profile',
        visibility: 'public',
        uploadedBy: user._id,
        rootAccountId: user.rootAccountId,
      },
      repoint: (asset) =>
        User.collection.updateOne(
          { _id: user._id, profilePicture: user.profilePicture },
          { $set: { profilePicture: publicImageUrl(asset) } }
        ),
    });
  }

  const lists = [
    { list: 'files', assetList: 'fileAssets', category: 'submission' },
    { list: 'teacherFeedbackFiles', assetList: 'teacherFeedbackFileAssets', category: 'feedback' },
  ];
  for (const { list, assetList, category } of lists) {
    const submissions = await Submission.collection
      .find({ $or: [{ [list]: holdsCloudinary }, { [`${list}.url`]: holdsCloudinary }] })
      .toArray();
    for (const submission of submissions) {
      const assignment = await Assignment.findById(submission.assignment).select('createdBy').lean();
      const course = assignment ? await resolveCourseForAssignment(assignment._id) : null;
      for (const item of submission[list]) {
        const isObject = typeof item === 'object' && item !== null;
        const url = isObject ? item.url : item;
        if (!holdsCloudinary.test(url)) continue;
        links.push({
          url,
          ownerId: submission._id,
          name: isObject ? item.originalName || item.name : undefined,
          fields: {
            category,
            visibility: 'course',
            accessScope: { enrolledOnly: true },
            uploadedBy:
              category === 'feedback'
                ? submission.gradedBy || course?.instructor || assignment?.createdBy
                : submission.submittedBy || submission.student,
            rootAccountId: submission.rootAccountId || course?.rootAccountId,
            courseId: course?._id,
            assignmentId: submission.assignment,
            submissionId: submission._id,
          },
          repoint: (asset) =>
            Submission.collection.updateOne(
              { _id: submission._id, [isObject ? `${list}.url` : list]: url },
              { $set: { [`${list}.$`]: buildDownloadPath(asset._id) }, $addToSet: { [assetList]: asset._id } }
            ),
        });
      }
    }
  }
  return links;
}

async function copyLegacyLink({ url, ownerId, name, fields, repoint }) {
  const source = await downloadFromCloudinary(url);
  if (!source.length) throw copyError('Cloudinary file is empty');
  const originalName = name || fileNameFromUrl(url);
  const extension = (path.extname(originalName) || path.extname(new URL(url).pathname)).toLowerCase();
  const mimeType = inferMimeFromName(`file${extension}`);
  // The same record and address always give the same key, so a repeated run reuses the first copy.
  const key = `migrated/links/${sha256(`${ownerId}|${fields.category}|${url}`)}${extension}`;
  const checksum = await putVerified(key, source, mimeType);

  const asset = await FileAsset.findOneAndUpdate(
    { storageKey: key },
    {
      $setOnInsert: {
        ...fields,
        accountId: fields.rootAccountId,
        institutionId: fields.rootAccountId ? String(fields.rootAccountId) : 'default',
        provider: 'r2',
        bucket: r2.r2Bucket(),
        path: key,
        originalName,
        mimeType,
        extension,
        size: source.length,
        checksumSha256: checksum,
        versionGroupId: `migrated_${sha256(key).slice(0, 16)}`,
        metadata: { cloudinaryOriginalUrl: url, cloudinaryOriginalPath: url },
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  const { modifiedCount } = await repoint(asset);
  return { bytes: source.length, references: modifiedCount };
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

  for (const link of limit ? [] : await findLegacyLinks()) {
    report.found += 1;
    if (!apply) continue;
    try {
      if (!link.fields.uploadedBy) throw copyError('No owner recorded');
      const result = await copyLegacyLink(link);
      report.copied += 1;
      report.bytesCopied += result.bytes;
      report.referencesUpdated += result.references;
    } catch (err) {
      report.failures.push({
        recordId: String(link.ownerId),
        category: `${link.fields.category} link`,
        error: err.message,
        publicReason: err.publicReason || err.name || 'Error',
      });
    }
    onProgress(report);
  }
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

const DELETED_FILE_LABEL = ' (deleted file)';

/**
 * Every place in the database that still holds a Cloudinary address. Leftovers of deleted files
 * are labelled, because nothing opens them any more.
 */
async function findRemainingCloudinaryLinks() {
  const db = mongoose.connection.db;
  const remaining = {};
  const liveFiles = new Set((await FileAsset.distinct('_id', { isDeleted: { $ne: true } })).map(String));
  const belongsToDeletedFile = (name, doc) =>
    (name === 'fileassets' && !liveFiles.has(String(doc._id))) ||
    (name === 'previewmanifests' && !liveFiles.has(String(doc.fileAssetId)));
  const collections = await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray();
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    for await (const doc of db.collection(name).find({})) {
      const found = new Set();
      collectCloudinaryPaths(doc, '', found);
      for (const field of found) {
        const label = `${name}.${field}${belongsToDeletedFile(name, doc) ? DELETED_FILE_LABEL : ''}`;
        remaining[label] = (remaining[label] || 0) + 1;
      }
    }
  }
  return remaining;
}

module.exports = { copyCloudinaryToR2, rollbackToCloudinary, findRemainingCloudinaryLinks, DELETED_FILE_LABEL };
