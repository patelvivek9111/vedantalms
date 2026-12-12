const sessionService = require('../services/docviewer/session.service');
const annotationService = require('../services/docviewer/annotation.service');
const { ensurePdfBuffer, isPdfAsset } = require('../services/docviewer/convert.service');
const exportService = require('../services/docviewer/export.service');
const feedbackAttachService = require('../services/docviewer/feedbackAttach.service');
const { createReadStreamForAsset } = require('../services/fileStorage.service');

function buildContentDisposition(disposition, originalName) {
  const fallback = disposition === 'attachment' ? 'download' : 'file';
  const name = String(originalName || fallback).replace(/[\r\n"]/g, '_').trim() || fallback;
  const asciiFallback = name.replace(/[^\x20-\x7E]/g, '_') || fallback;
  const encoded = encodeURIComponent(name);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function reqOpts(req) {
  return { ip: req.ip, requestId: req.requestId };
}

exports.createSession = async (req, res) => {
  try {
    const data = await sessionService.createSession(req.user, req.body || {}, {
      ...reqOpts(req),
      rootAccountId: req.rootAccountId,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to create DocViewer session',
    });
  }
};

exports.getSession = async (req, res) => {
  try {
    const data = await sessionService.getSession(req.user, req.params.id);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to load DocViewer session',
    });
  }
};

exports.streamDocument = async (req, res) => {
  try {
    const { session, asset } = await sessionService.loadSessionAsset(
      req.user,
      req.params.id,
      reqOpts(req)
    );
    const inlineName = session.converted
      ? String(session.originalName || 'document').replace(/\.[^.]+$/, '') + '.pdf'
      : session.originalName || 'document.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildContentDisposition('inline', inlineName));
    res.setHeader('Cache-Control', 'private, no-store');

    // Native PDF on local disk: stream without buffering entire file into RAM.
    if (isPdfAsset(asset) && !session.converted) {
      const localStream = createReadStreamForAsset(asset);
      if (localStream) {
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
    }

    const buf = await ensurePdfBuffer(asset);
    res.send(buf);
  } catch (error) {
    if (!res.headersSent) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Failed to stream document',
      });
    }
    res.destroy();
  }
};

exports.downloadAnnotatedPdf = async (req, res) => {
  try {
    const result = await exportService.buildAnnotatedPdf(
      req.user,
      req.params.id,
      reqOpts(req)
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition('attachment', result.filename)
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Binary PDF built server-side, sent as an attachment with an explicit Content-Type: not HTML.
    // nosemgrep: javascript.express.security.audit.xss.direct-response-write.direct-response-write
    res.send(result.buffer);
  } catch (error) {
    if (!res.headersSent) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Failed to download annotated PDF',
      });
    }
    res.destroy();
  }
};

exports.attachAnnotatedPdfToFeedback = async (req, res) => {
  try {
    const data = await feedbackAttachService.attachAnnotatedPdfToFeedback(
      req.user,
      req.params.id,
      reqOpts(req)
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to add annotated PDF to student feedback',
    });
  }
};

exports.listAnnotations = async (req, res) => {
  try {
    const data = await annotationService.listAnnotations(req.user, req.params.id, reqOpts(req));
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to list annotations',
    });
  }
};

exports.createAnnotation = async (req, res) => {
  try {
    const data = await annotationService.createAnnotation(
      req.user,
      req.params.id,
      req.body || {},
      reqOpts(req)
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to create annotation',
    });
  }
};

exports.updateAnnotation = async (req, res) => {
  try {
    const data = await annotationService.updateAnnotation(
      req.user,
      req.params.id,
      req.params.aid,
      req.body || {},
      reqOpts(req)
    );
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to update annotation',
    });
  }
};

exports.deleteAnnotation = async (req, res) => {
  try {
    const data = await annotationService.softDeleteAnnotation(
      req.user,
      req.params.id,
      req.params.aid,
      reqOpts(req)
    );
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to delete annotation',
    });
  }
};

exports.addComment = async (req, res) => {
  try {
    const data = await annotationService.addComment(
      req.user,
      req.params.id,
      req.params.aid,
      req.body || {},
      reqOpts(req)
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to add comment',
    });
  }
};

exports.updateComment = async (req, res) => {
  try {
    const data = await annotationService.updateComment(
      req.user,
      req.params.id,
      req.params.aid,
      req.params.cid,
      req.body || {},
      reqOpts(req)
    );
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to update comment',
    });
  }
};
