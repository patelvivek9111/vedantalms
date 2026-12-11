const { isPeerReviewsEnabled } = require('../services/peerReview/flags.service');

function requirePeerReviewsEnabled(req, res, next) {
  if (!isPeerReviewsEnabled()) {
    return res.status(403).json({ message: 'Peer reviews are disabled on this platform' });
  }
  return next();
}

module.exports = { requirePeerReviewsEnabled };
