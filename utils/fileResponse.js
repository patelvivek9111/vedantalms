const FileAsset = require('../models/fileAsset.model');
const { serializeFileAsset } = require('../services/fileAsset.service');

/** preloaded: a Map from preloadFileAssets, when many documents are answered at once. */
async function loadSerializedFileAssets(fileAssetIds, userId = null, preloaded = null) {
  if (!fileAssetIds?.length) return [];
  const assets = preloaded
    ? [...fileAssetIds].sort().map((id) => preloaded.get(id)).filter(Boolean)
    : await FileAsset.find({ _id: { $in: fileAssetIds }, isDeleted: false }).lean();
  return assets.map((a) => serializeFileAsset(a, userId)).filter(Boolean);
}

/**
 * Merge canonical file asset download URLs with legacy string paths for API backward compatibility.
 */
function referencedFileIds(assetIds, urls) {
  const ids = new Set();
  for (const id of assetIds || []) {
    if (id) ids.add(String(id));
  }
  for (const url of urls) {
    if (typeof url !== 'string') continue;
    const match = url.match(/\/api\/files\/([a-f0-9]{24})/i);
    if (match) ids.add(match[1].toLowerCase());
  }
  return ids;
}

/** Load the files of many documents with one query. */
async function preloadFileAssets(docs) {
  const ids = new Set();
  for (const doc of docs) {
    for (const id of referencedFileIds(doc.fileAssets, [...(doc.files || []), ...(doc.attachments || [])])) ids.add(id);
    for (const id of referencedFileIds(doc.teacherFeedbackFileAssets, doc.teacherFeedbackFiles || [])) ids.add(id);
  }
  if (!ids.size) return new Map();
  const assets = await FileAsset.find({ _id: { $in: [...ids] }, isDeleted: false }).lean();
  return new Map(assets.map((asset) => [String(asset._id), asset]));
}

async function buildClientFileList(doc, userId = null, preloaded = null) {
  const legacyUrls = [...(doc.files || []), ...(doc.attachments || [])].filter(Boolean);
  const ids = referencedFileIds(doc.fileAssets, legacyUrls);

  const fromAssets = await loadSerializedFileAssets([...ids], userId, preloaded);
  const seenUrls = new Set(fromAssets.map((f) => f.url));
  const merged = [...fromAssets];

  for (const url of legacyUrls) {
    if (typeof url !== 'string') continue;
    if (url.includes('/api/files/')) continue;
    if (!seenUrls.has(url)) {
      const originalName = (() => {
        try {
          const path = /^https?:\/\//i.test(url) ? new URL(url).pathname : url.split(/[?#]/)[0];
          return decodeURIComponent(path.split('/').filter(Boolean).pop() || '') || undefined;
        } catch {
          return (url.split('/').pop() || '').split(/[?#]/)[0] || undefined;
        }
      })();
      merged.push({
        url,
        path: url,
        legacy: true,
        originalName,
        name: originalName,
      });
      seenUrls.add(url);
    }
  }

  return merged;
}

async function buildTeacherFeedbackClientFiles(doc, userId = null, preloaded = null) {
  const legacyUrls = [...(doc.teacherFeedbackFiles || [])].filter(Boolean);
  const ids = referencedFileIds(doc.teacherFeedbackFileAssets, legacyUrls);

  const fromAssets = await loadSerializedFileAssets([...ids], userId, preloaded);
  const seenUrls = new Set(fromAssets.map((f) => f.url));
  const merged = [...fromAssets];

  for (const url of legacyUrls) {
    if (typeof url !== 'string') continue;
    if (url.includes('/api/files/')) continue;
    if (!seenUrls.has(url)) {
      const originalName = (() => {
        try {
          const path = /^https?:\/\//i.test(url) ? new URL(url).pathname : url.split(/[?#]/)[0];
          return decodeURIComponent(path.split('/').filter(Boolean).pop() || '') || undefined;
        } catch {
          return (url.split('/').pop() || '').split(/[?#]/)[0] || undefined;
        }
      })();
      merged.push({
        url,
        path: url,
        legacy: true,
        originalName,
        name: originalName,
      });
      seenUrls.add(url);
    }
  }

  return merged;
}

module.exports = {
  loadSerializedFileAssets,
  preloadFileAssets,
  buildClientFileList,
  buildTeacherFeedbackClientFiles,
};
