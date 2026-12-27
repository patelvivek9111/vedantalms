const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const FileAsset = require('../models/fileAsset.model');
const fileAccessService = require('../services/fileAccess.service');
const { createReadStreamForAsset, readStoredContent } = require('../services/fileStorage.service');
const academicAuditService = require('../services/academicAudit.service');
const ferpaAudit = require('../services/ferpaAudit.service');
const { assertSafeForDownload } = require('../services/fileScan.service');
const { listVersionsForAsset } = require('../services/fileVersioning.service');
const { buildDownloadPathForUser } = require('../services/fileAsset.service');
const { ZIP_DIR } = require('../services/bulkDownload.service');
const { isPathInside } = require('../config/paths');
const { getSignedCloudinaryUrl } = require('../utils/cloudinary');
const r2 = require('../utils/r2');

function redirectToRemotePreview(res, url, { download = false, fileName } = {}) {
  const signed = getSignedCloudinaryUrl(url, { download, resourceType: 'auto', fileName });
  return res.redirect(302, signed || url);
}

function pipeLocalPreviewFile(res, filePath, contentType) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).json({ success: false, message: 'Preview unavailable' });
    else res.destroy();
  });
  stream.pipe(res);
}

/** Headers are set only once the object is found, so an error response never inherits them. */
async function pipeR2Object(res, key, setHeaders) {
  const object = await r2.getObjectStream(key);
  res.setHeader('Content-Type', object.contentType || 'application/octet-stream');
  setHeaders();
  if (object.size != null) res.setHeader('Content-Length', object.size);
  // Closes the R2 request if the browser goes away.
  pipeline(object.stream, res, () => {});
}

exports.getFileMetadata = async (req, res) => {
  try {
    const { id } = req.params;
    const { asset } = await fileAccessService.assertCanAccessFileAsset(req.user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: {
        id: asset._id,
        originalName: asset.originalName,
        mimeType: asset.mimeType,
        size: asset.size,
        category: asset.category,
        visibility: asset.visibility,
        courseId: asset.courseId,
        assignmentId: asset.assignmentId,
        submissionId: asset.submissionId,
        createdAt: asset.createdAt,
        lifecycleLocked: asset.lifecycleLocked,
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

/** RFC 5987 Content-Disposition so browsers save the uploaded original filename. */
function buildContentDisposition(disposition, originalName) {
  const fallback = disposition === 'attachment' ? 'download' : 'file';
  const name = String(originalName || fallback).replace(/[\r\n"]/g, '_').trim() || fallback;
  const asciiFallback = name.replace(/[^\x20-\x7E]/g, '_') || fallback;
  const encoded = encodeURIComponent(name);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function applyFileResponseHeaders(res, asset, { download = true, contentType } = {}) {
  res.setHeader('Content-Type', contentType || asset.mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    buildContentDisposition(download ? 'attachment' : 'inline', asset.originalName)
  );
}

/**
 * Stream or download a FileAsset.
 * allowRedirect=false forces a same-origin body (required for in-browser blob previews).
 * Cloudinary 302 redirects break authenticated fetch().blob() due to CORS.
 */
async function streamAssetToResponse(req, res, asset, { download = true, allowRedirect = true } = {}) {
  await academicAuditService.recordAuditEvent({
    actorId: req.user?._id,
    entityType: 'file_asset',
    entityId: asset._id,
    action: download ? 'file_download' : 'file_stream',
    ip: req.ip,
    requestId: req.requestId,
    metadata: { category: asset.category, allowRedirect },
  }).catch(() => {});

  if (
    allowRedirect &&
    asset.provider === 'cloudinary' &&
    asset.metadata?.providerUrl
  ) {
    const signedUrl = getSignedCloudinaryUrl(asset.metadata.providerUrl, {
      download,
      resourceType: asset.metadata?.resourceType || 'auto',
      fileName: asset.originalName,
    });
    if (signedUrl) {
      return res.redirect(302, signedUrl);
    }
  }

  if (asset.provider === 'r2') {
    try {
      await pipeR2Object(res, asset.path, () => applyFileResponseHeaders(res, asset, { download }));
    } catch (err) {
      if (err.statusCode !== 404) console.error('R2 read failed:', err.message);
      res.status(err.statusCode === 404 ? 404 : 502).json({
        success: false,
        message: err.statusCode === 404 ? 'File not found' : 'File storage is unavailable. Please try again.',
      });
    }
    return;
  }

  const localStream = createReadStreamForAsset(asset);
  if (localStream) {
    applyFileResponseHeaders(res, asset, { download });
    localStream.on('error', () => {
      if (!res.headersSent) {
        res.status(404).json({ success: false, message: 'File not found on disk' });
      } else {
        res.destroy();
      }
    });
    localStream.pipe(res);
    return;
  }

  try {
    const buf = await readStoredContent(asset);
    applyFileResponseHeaders(res, asset, { download });
    res.send(buf);
  } catch (err) {
    if (!res.headersSent) {
      res.status(404).json({
        success: false,
        message: err.message || 'File not found on disk',
      });
    }
  }
}

exports.downloadFile = async (req, res) => {
  const fileDownloadGovernance = require('../services/fileDownloadGovernance.service');
  try {
    const { id } = req.params;
    const { token } = req.query;

    const user = req.user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    if (token) {
      if (!fileAccessService.verifyFileDownloadToken(id, user._id, token)) {
        await ferpaAudit.recordFerpaEvent({
          actorId: user._id,
          action: 'ferpa_suspicious_access',
          entityType: 'file_asset',
          entityId: id,
          ip: req.ip,
          requestId: req.requestId,
          metadata: { reason: 'invalid_file_download_token' },
        }).catch(() => {});
        return res.status(403).json({ success: false, message: 'Invalid or expired download token' });
      }
    }

    const { asset } = await fileAccessService.assertCanAccessFileAsset(user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    assertSafeForDownload(asset);
    await fileDownloadGovernance.assertDownloadRateLimit(user, id, { ip: req.ip });
    await fileDownloadGovernance.recordGeographicAccess(user, id, req);

    await streamAssetToResponse(req, res, asset, { download: true });
  } catch (error) {
    if (!res.headersSent) {
      res.status(error.statusCode || 500).json({ success: false, message: error.message });
    } else {
      res.destroy();
    }
  }
};

exports.streamFile = async (req, res) => {
  try {
    const { id } = req.params;
    const { token } = req.query;
    const user = req.user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    const fileDownloadGovernance = require('../services/fileDownloadGovernance.service');
    await fileDownloadGovernance.assertStreamRateLimit(user, id, { ip: req.ip });
    if (token && !fileAccessService.verifyFileDownloadToken(id, user._id, token)) {
      return res.status(403).json({ success: false, message: 'Invalid or expired download token' });
    }
    const { asset } = await fileAccessService.assertCanAccessFileAsset(req.user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    assertSafeForDownload(asset);
    // Never redirect: preview iframes fetch this into a blob: URL (same-origin required).
    await streamAssetToResponse(req, res, asset, { download: false, allowRedirect: false });
  } catch (error) {
    if (!res.headersSent) {
      res.status(error.statusCode || 500).json({ success: false, message: error.message });
    } else {
      res.destroy();
    }
  }
};

/** Profile pictures and school branding: loaded by <img> tags, so no sign-in. */
exports.getPublicImage = async (req, res) => {
  try {
    const { id } = req.params;
    const { isPublicImage, loadPublicImage } = require('../services/publicImage.service');
    const asset = /^[a-f0-9]{24}$/i.test(id) ? await FileAsset.findById(id).lean() : null;
    if (!isPublicImage(asset)) {
      return res.status(404).json({ success: false, message: 'Image not found' });
    }
    const image = await loadPublicImage(asset);
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // An original we could not re-encode is never opened as a page; <img> still shows it.
    if (!image.resized) res.setHeader('Content-Disposition', 'attachment');
    return res.end(image.body);
  } catch (error) {
    return res.status(error.statusCode || 502).json({ success: false, message: 'Image unavailable' });
  }
};

exports.getFileVersions = async (req, res) => {
  try {
    const { id } = req.params;
    await fileAccessService.assertCanAccessFileAsset(req.user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    const { current, versions } = await listVersionsForAsset(id);
    const mapVersion = (v) =>
      v
        ? {
            id: v._id,
            originalName: v.originalName,
            mimeType: v.mimeType,
            size: v.size,
            versionNumber: v.versionNumber,
            isCurrentVersion: v.isCurrentVersion,
            lifecycleLocked: v.lifecycleLocked,
            scanStatus: v.scanStatus,
            createdAt: v.createdAt,
            uploadedBy: v.uploadedBy
              ? {
                  id: v.uploadedBy._id,
                  name: `${v.uploadedBy.firstName || ''} ${v.uploadedBy.lastName || ''}`.trim(),
                }
              : null,
            downloadUrl: buildDownloadPathForUser(String(v._id), req.user._id),
          }
        : null;

    res.json({
      success: true,
      data: {
        current: mapVersion(current),
        versions: versions.map(mapVersion),
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.listCourseFiles = async (req, res) => {
  try {
    const fileList = require('../services/fileList.service');
    const data = await fileList.listFileAssetsCursor({
      courseId: req.query.courseId,
      category: req.query.category,
      assignmentId: req.query.assignmentId,
      cursor: req.query.cursor,
      limit: Math.min(parseInt(req.query.limit || '50', 10), 100),
      userId: req.user._id,
    });
    res.json({ success: true, data });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.batchFileMetadata = async (req, res) => {
  try {
    const fileList = require('../services/fileList.service');
    const ids = Array.isArray(req.body.fileAssetIds) ? req.body.fileAssetIds : [];
    const data = await fileList.batchMetadata(ids, req.user._id);
    res.json({ success: true, data });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.getPreviewInfo = async (req, res) => {
  try {
    const { id } = req.params;
    const { asset } = await fileAccessService.assertCanAccessFileAsset(req.user, id, { ip: req.ip });
    const previewJob = require('../services/filePreviewJob.service');
    const manifest = await previewJob.getPreviewManifest(id);
    const clientDocx = previewJob.isClientRenderedDocx(asset.mimeType, asset.originalName);
    const hasTextPreview = Boolean(manifest?.previewPath) && !clientDocx;
    res.json({
      success: true,
      data: {
        manifest,
        clientRendered: clientDocx,
        thumbnailUrl:
          !clientDocx && manifest?.status === 'ready'
            ? `/api/files/${id}/preview/thumbnail`
            : null,
        streamUrl: hasTextPreview ? `/api/files/${id}/preview/content` : null,
        previewCorrupted: clientDocx ? false : manifest?.previewCorrupted,
        previewLastGeneratedAt: manifest?.previewLastGeneratedAt,
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.regeneratePreview = async (req, res) => {
  try {
    const { id } = req.params;
    await fileAccessService.assertCanAccessFileAsset(req.user, id, { ip: req.ip });
    const previewJob = require('../services/filePreviewJob.service');
    const result = await previewJob.processPreviewJob(id, {
      actorId: req.user._id,
      regenerate: true,
    });
    res.json({ success: true, data: { result } });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.streamPreviewThumbnail = async (req, res) => {
  try {
    const { id } = req.params;
    const { asset } = await fileAccessService.assertCanAccessFileAsset(req.user, id, { ip: req.ip });
    const previewJob = require('../services/filePreviewJob.service');
    const manifest = await previewJob.getPreviewManifest(id);
    const ref = previewJob.resolveSecurePreviewRef(manifest, 'thumbnail');
    if (!ref) {
      return res.status(404).json({ success: false, message: 'Preview not available' });
    }
    if (ref.type === 'remote') {
      return redirectToRemotePreview(res, ref.url, { download: false });
    }
    if (ref.type === 'r2') {
      return await pipeR2Object(res, ref.key, () => {
        res.setHeader('Cache-Control', 'private, max-age=3600');
      });
    }
    pipeLocalPreviewFile(res, ref.path, asset.mimeType || 'application/octet-stream');
  } catch (error) {
    if (!res.headersSent) res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.streamPreviewContent = async (req, res) => {
  try {
    const { id } = req.params;
    await fileAccessService.assertCanAccessFileAsset(req.user, id, { ip: req.ip });
    const previewJob = require('../services/filePreviewJob.service');
    const manifest = await previewJob.getPreviewManifest(id);
    const ref = previewJob.resolveSecurePreviewRef(manifest, 'content');
    if (!ref) {
      return res.status(404).json({ success: false, message: 'Preview content not available' });
    }
    if (ref.type === 'remote') {
      return redirectToRemotePreview(res, ref.url, { download: false });
    }
    if (ref.type === 'r2') {
      return await pipeR2Object(res, ref.key, () => {
        res.setHeader('Cache-Control', 'private, max-age=3600');
      });
    }
    const ext = require('path').extname(ref.path).toLowerCase();
    const type = ext === '.pdf' ? 'application/pdf' : 'text/plain; charset=utf-8';
    pipeLocalPreviewFile(res, ref.path, type);
  } catch (error) {
    if (!res.headersSent) res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.createDownloadToken = async (req, res) => {
  try {
    const { id } = req.params;
    await fileAccessService.assertCanAccessFileAsset(req.user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    const { token, expiresAt } = fileAccessService.createFileDownloadToken(id, req.user._id);
    res.json({
      success: true,
      data: {
        token,
        expiresAt,
        downloadUrl: `/api/files/${id}/download?token=${encodeURIComponent(token)}`,
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

exports.downloadZipArchive = async (req, res) => {
  try {
    const { zipId } = req.params;
    const { token } = req.query;
    const user = req.user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!zipId || !/^zip-\d+-[a-f0-9]+$/.test(zipId)) {
      return res.status(400).json({ success: false, message: 'Invalid zip id' });
    }
    if (!token || !fileAccessService.verifyFileDownloadToken(zipId, user._id, token)) {
      await ferpaAudit.recordFerpaEvent({
        actorId: user._id,
        action: 'ferpa_suspicious_access',
        entityType: 'file_asset',
        entityId: zipId,
        ip: req.ip,
        requestId: req.requestId,
        metadata: { reason: 'invalid_zip_download_token' },
      }).catch(() => {});
      return res.status(403).json({ success: false, message: 'Invalid or expired download token' });
    }

    // zipId is validated via download token; path is confined under ZIP_DIR.
    const zipPath = path.join(ZIP_DIR, `${zipId}.zip`); // nosemgrep: javascript.express.security.audit.express-path-join-resolve-traversal.express-path-join-resolve-traversal
    if (!isPathInside(zipPath, ZIP_DIR) || !fs.existsSync(zipPath)) {
      return res.status(404).json({ success: false, message: 'ZIP archive not found or expired' });
    }

    await academicAuditService.recordAuditEvent({
      actorId: user._id,
      entityType: 'file_asset',
      entityId: 'bulk_zip',
      action: 'file_bulk_zip_download',
      ip: req.ip,
      requestId: req.requestId,
      metadata: { zipId },
    }).catch(() => {});

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(`${zipId}.zip`)}"`);
    const stream = fs.createReadStream(zipPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).json({ success: false, message: 'ZIP archive unavailable' });
    });
    stream.pipe(res);
  } catch (error) {
    if (!res.headersSent) {
      res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  }
};

/** For SIS routes that check access themselves and then stream a stored file. */
exports.streamAssetToResponse = streamAssetToResponse;
