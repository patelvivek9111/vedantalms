const express = require('express');
const router = express.Router({ mergeParams: true });
const { protect, authorize } = require('../middleware/auth');
const { requirePeerReviewsEnabled } = require('../middleware/peerReviewsEnabled');
const peerReviewController = require('../controllers/peerReview.controller');

router.use(protect, requirePeerReviewsEnabled);

// Instructor management
router.get(
  '/',
  authorize(['teacher', 'admin']),
  peerReviewController.listPeerReviews
);
router.post(
  '/',
  authorize(['teacher', 'admin']),
  peerReviewController.createPeerReview
);
router.post(
  '/auto',
  authorize(['teacher', 'admin']),
  peerReviewController.autoAssignPeerReviews
);
router.delete(
  '/:prid',
  authorize(['teacher', 'admin']),
  peerReviewController.deletePeerReview
);

// Student / reviewer
router.get('/mine', peerReviewController.listMyPeerReviews);
router.get('/:prid', peerReviewController.getPeerReviewForAssessor);
router.post('/:prid/comments', peerReviewController.addPeerReviewComment);
router.put('/:prid/rubric', peerReviewController.savePeerReviewRubric);

module.exports = router;
