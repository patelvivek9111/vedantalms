const { isDocViewerAnnotationsEnabled } = require('../services/docviewer/flags.service');

/**
 * Blocks DocViewer API when the feature flag is off (default).
 */
function requireDocViewerEnabled(req, res, next) {
  if (!isDocViewerAnnotationsEnabled()) {
    return res.status(403).json({
      success: false,
      message: 'DocViewer is disabled',
      code: 'DOCVIEWER_DISABLED',
    });
  }
  return next();
}

module.exports = { requireDocViewerEnabled };
