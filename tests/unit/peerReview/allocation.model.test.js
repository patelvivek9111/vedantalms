const mongoose = require('mongoose');

describe('PeerReviewAllocation model (Phase 0)', () => {
  it('exports a mongoose model with required peer fields', () => {
    jest.resetModules();
    const PeerReviewAllocation = require('../../../models/peerReviewAllocation.model');
    expect(PeerReviewAllocation.modelName).toBe('PeerReviewAllocation');
    const paths = PeerReviewAllocation.schema.paths;
    expect(paths.assignment).toBeTruthy();
    expect(paths.assessor).toBeTruthy();
    expect(paths.user).toBeTruthy();
    expect(paths.submission).toBeTruthy();
    expect(paths.workflowState.enumValues).toEqual(['assigned', 'completed']);
    expect(paths.comments).toBeTruthy();
  });

  it('Assignment schema includes peer review defaults off', () => {
    jest.resetModules();
    // Avoid re-compiling if already registered in the same jest worker
    const Assignment =
      mongoose.models.Assignment || require('../../../models/Assignment');
    const paths = Assignment.schema.paths;
    expect(paths.peerReviews.defaultValue).toBe(false);
    expect(paths.automaticPeerReviews.defaultValue).toBe(false);
    expect(paths.anonymousPeerReviews.defaultValue).toBe(false);
    expect(paths.intraGroupPeerReviews.defaultValue).toBe(false);
    expect(paths.peerReviewCount.defaultValue).toBe(1);
  });
});
