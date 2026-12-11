const { isPeerReviewsEnabled } = require('./flags.service');

function parseBooleanFlag(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return fallback;
}

function parsePeerReviewCount(value, fallback = 1) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(50, Math.max(1, n));
}

function parseOptionalDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Normalize peer-review fields from create/update request bodies.
 * Returns null when the global flag is off (ignore peer fields safely).
 */
function normalizePeerReviewFields(body = {}, existing = null) {
  if (!isPeerReviewsEnabled()) {
    return null;
  }

  const peerReviews = parseBooleanFlag(
    body.peerReviews ?? body.peer_reviews,
    existing ? Boolean(existing.peerReviews) : false
  );

  if (!peerReviews) {
    return {
      peerReviews: false,
      automaticPeerReviews: false,
      peerReviewCount: existing?.peerReviewCount || 1,
      anonymousPeerReviews: false,
      intraGroupPeerReviews: false,
      peerReviewsAssignAt: null,
    };
  }

  const automaticPeerReviews = parseBooleanFlag(
    body.automaticPeerReviews ?? body.automatic_peer_reviews,
    existing ? Boolean(existing.automaticPeerReviews) : false
  );

  return {
    peerReviews: true,
    automaticPeerReviews,
    peerReviewCount: parsePeerReviewCount(
      body.peerReviewCount ?? body.peer_review_count,
      existing?.peerReviewCount || 1
    ),
    anonymousPeerReviews: parseBooleanFlag(
      body.anonymousPeerReviews ?? body.anonymous_peer_reviews,
      existing ? Boolean(existing.anonymousPeerReviews) : false
    ),
    intraGroupPeerReviews: parseBooleanFlag(
      body.intraGroupPeerReviews ?? body.intra_group_peer_reviews,
      existing ? Boolean(existing.intraGroupPeerReviews) : false
    ),
    peerReviewsAssignAt:
      body.peerReviewsAssignAt !== undefined || body.peer_reviews_assign_at !== undefined
        ? parseOptionalDate(body.peerReviewsAssignAt ?? body.peer_reviews_assign_at)
        : existing?.peerReviewsAssignAt || null,
  };
}

function applyPeerReviewFields(target, fields) {
  if (!fields || !target) return target;
  Object.assign(target, fields);
  return target;
}

function serializePeerReviewConfig(assignment) {
  if (!assignment) return null;
  return {
    peerReviews: Boolean(assignment.peerReviews),
    automaticPeerReviews: Boolean(assignment.automaticPeerReviews),
    peerReviewCount: Number(assignment.peerReviewCount) || 1,
    anonymousPeerReviews: Boolean(assignment.anonymousPeerReviews),
    intraGroupPeerReviews: Boolean(assignment.intraGroupPeerReviews),
    peerReviewsAssignAt: assignment.peerReviewsAssignAt || null,
  };
}

module.exports = {
  parseBooleanFlag,
  parsePeerReviewCount,
  normalizePeerReviewFields,
  applyPeerReviewFields,
  serializePeerReviewConfig,
};
