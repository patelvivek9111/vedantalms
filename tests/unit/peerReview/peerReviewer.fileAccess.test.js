jest.mock('../../../models/peerReviewAllocation.model', () => ({
  findOne: jest.fn(),
}));

const PeerReviewAllocation = require('../../../models/peerReviewAllocation.model');
const {
  isAssignedPeerReviewerForSubmission,
} = require('../../../services/fileAccess.service');

describe('isAssignedPeerReviewerForSubmission', () => {
  beforeEach(() => {
    PeerReviewAllocation.findOne.mockReset();
  });

  it('returns true when an active allocation exists', async () => {
    PeerReviewAllocation.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: 'pr1' }),
      }),
    });
    await expect(
      isAssignedPeerReviewerForSubmission('assessor1', 'sub1', 'asn1')
    ).resolves.toBe(true);
  });

  it('returns false when no allocation exists', async () => {
    PeerReviewAllocation.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    await expect(
      isAssignedPeerReviewerForSubmission('assessor1', 'sub1', 'asn1')
    ).resolves.toBe(false);
  });

  it('returns false when ids are missing', async () => {
    await expect(isAssignedPeerReviewerForSubmission(null, 'sub1')).resolves.toBe(false);
    expect(PeerReviewAllocation.findOne).not.toHaveBeenCalled();
  });
});
