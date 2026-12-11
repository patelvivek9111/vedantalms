const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDocViewerEnabled } = require('../middleware/docviewerEnabled');
const {
  documentLimiter,
  downloadLimiter,
  annotateWriteLimiter,
} = require('../middleware/docviewerRateLimit');
const docviewerController = require('../controllers/docviewer.controller');

router.use(protect);
router.use(requireDocViewerEnabled);

router.post('/sessions', docviewerController.createSession);
router.get('/sessions/:id', docviewerController.getSession);
router.get('/sessions/:id/document', documentLimiter, docviewerController.streamDocument);
router.get('/sessions/:id/download.pdf', downloadLimiter, docviewerController.downloadAnnotatedPdf);
router.post(
  '/sessions/:id/attach-feedback',
  downloadLimiter,
  docviewerController.attachAnnotatedPdfToFeedback
);
router.get('/sessions/:id/annotations', docviewerController.listAnnotations);
router.post('/sessions/:id/annotations', annotateWriteLimiter, docviewerController.createAnnotation);
router.patch(
  '/sessions/:id/annotations/:aid',
  annotateWriteLimiter,
  docviewerController.updateAnnotation
);
router.delete(
  '/sessions/:id/annotations/:aid',
  annotateWriteLimiter,
  docviewerController.deleteAnnotation
);
router.post(
  '/sessions/:id/annotations/:aid/comments',
  annotateWriteLimiter,
  docviewerController.addComment
);
router.patch(
  '/sessions/:id/annotations/:aid/comments/:cid',
  annotateWriteLimiter,
  docviewerController.updateComment
);

module.exports = router;
