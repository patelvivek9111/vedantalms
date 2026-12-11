const {
  parseBool,
  isPeerReviewsEnabled,
} = require('../../../services/peerReview/flags.service');
const {
  normalizePeerReviewFields,
  parsePeerReviewCount,
} = require('../../../services/peerReview/peerReviewConfig.service');

describe('peer review flags / config (Phase 0)', () => {
  const prev = process.env.PEER_REVIEWS_ENABLED;

  afterEach(() => {
    if (prev == null) delete process.env.PEER_REVIEWS_ENABLED;
    else process.env.PEER_REVIEWS_ENABLED = prev;
  });

  it('defaults peer reviews platform flag to enabled when unset', () => {
    delete process.env.PEER_REVIEWS_ENABLED;
    expect(isPeerReviewsEnabled()).toBe(true);
  });

  it('parseBool handles common truthy/falsy strings', () => {
    expect(parseBool('true')).toBe(true);
    expect(parseBool('0')).toBe(false);
    expect(parseBool(undefined, true)).toBe(true);
  });

  it('normalizes off config when peerReviews false', () => {
    const fields = normalizePeerReviewFields({ peerReviews: false });
    expect(fields).toEqual({
      peerReviews: false,
      automaticPeerReviews: false,
      peerReviewCount: 1,
      anonymousPeerReviews: false,
      intraGroupPeerReviews: false,
      peerReviewsAssignAt: null,
    });
  });

  it('normalizes Canvas-style peer fields when enabled', () => {
    const fields = normalizePeerReviewFields({
      peer_reviews: true,
      automatic_peer_reviews: true,
      peer_review_count: 2,
      anonymous_peer_reviews: true,
      intra_group_peer_reviews: true,
    });
    expect(fields.peerReviews).toBe(true);
    expect(fields.automaticPeerReviews).toBe(true);
    expect(fields.peerReviewCount).toBe(2);
    expect(fields.anonymousPeerReviews).toBe(true);
    expect(fields.intraGroupPeerReviews).toBe(true);
  });

  it('clamps peerReviewCount', () => {
    expect(parsePeerReviewCount(0)).toBe(1);
    expect(parsePeerReviewCount(99)).toBe(50);
    expect(parsePeerReviewCount('3')).toBe(3);
  });
});
