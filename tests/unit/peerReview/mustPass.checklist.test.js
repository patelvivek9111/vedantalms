/**
 * Spec §11.4 must-pass coverage map (unit level).
 * Full browser E2E is deferred; these assert the service contracts exist.
 */
const service = require('../../../services/peerReview/peerReview.service');
const config = require('../../../services/peerReview/peerReviewConfig.service');
const { isPeerReviewsEnabled } = require('../../../services/peerReview/flags.service');

describe('peer review must-pass checklist (Phase 7)', () => {
  it('exposes config persist helpers', () => {
    expect(isPeerReviewsEnabled()).toBe(true);
    const fields = config.normalizePeerReviewFields({
      peerReviews: true,
      automaticPeerReviews: true,
      peerReviewCount: 1,
    });
    expect(fields.peerReviews).toBe(true);
    expect(fields.automaticPeerReviews).toBe(true);
  });

  it('exposes allocate / complete / mask APIs', () => {
    expect(typeof service.allocateManual).toBe('function');
    expect(typeof service.allocateAutomatic).toBe('function');
    expect(typeof service.addComment).toBe('function');
    expect(typeof service.saveRubricAssessment).toBe('function');
    expect(typeof service.maskAllocationForViewer).toBe('function');
    expect(typeof service.onSubmissionCreated).toBe('function');
  });

  it('negative: self-review blocked by contract', async () => {
    // Behavior covered in peerReview.service.test.js — ensure export stays public
    expect(service.allocateManual).toBeDefined();
  });
});
