import { describe, expect, it } from 'vitest';
import { displayName } from '../../../src/services/peerReviewApi';

describe('peerReview displayName', () => {
  it('formats real names', () => {
    expect(displayName({ _id: '1', firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace');
  });

  it('formats anonymous labels', () => {
    expect(
      displayName({ _id: '1', firstName: 'Anonymous', lastName: 'Student', anonymous: true })
    ).toBe('Anonymous Student');
  });
});
