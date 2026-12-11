import { describe, expect, it } from 'vitest';
import { canAnnotatePeerReview } from '../../../src/features/docviewer/flags';

describe('canAnnotatePeerReview (Phase 5)', () => {
  it('allows annotate outside peer review context', () => {
    expect(canAnnotatePeerReview({ isPeerReviewContext: false, anonymousPeerReviews: true })).toBe(
      true
    );
  });

  it('blocks annotate for anonymous peer reviews', () => {
    expect(canAnnotatePeerReview({ isPeerReviewContext: true, anonymousPeerReviews: true })).toBe(
      false
    );
  });

  it('allows annotate for named peer reviews', () => {
    expect(canAnnotatePeerReview({ isPeerReviewContext: true, anonymousPeerReviews: false })).toBe(
      true
    );
  });
});
