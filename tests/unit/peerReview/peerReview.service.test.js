jest.mock('../../../models/peerReviewAllocation.model', () => {
  const chain = {
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([]),
    select: jest.fn().mockReturnThis(),
  };
  const Model = {
    find: jest.fn(() => chain),
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
  };
  return Model;
});

jest.mock('../../../models/Assignment', () => ({
  findById: jest.fn(),
}));

jest.mock('../../../models/Submission', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock('../../../models/Group', () => ({
  find: jest.fn(() => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([]) })),
}));

jest.mock('../../../services/peerReview/resolveUsers.service', () => ({
  getUserModel: jest.fn(() => ({})),
  asId: (value) => {
    if (!value) return null;
    if (typeof value === 'string') return value;
    if (value._id) return String(value._id);
    return String(value);
  },
  toPublicUser: (user) =>
    user
      ? {
          _id: String(user._id),
          firstName: user.firstName || '',
          lastName: user.lastName || '',
          email: user.email || '',
        }
      : null,
  resolveUsersByIds: jest.fn(async (ids = []) => {
    const map = new Map();
    for (const id of ids) {
      const key = String(id?._id || id || '');
      if (!key) continue;
      map.set(key, {
        _id: key,
        firstName: `First${key.slice(-2)}`,
        lastName: `Last${key.slice(-2)}`,
        email: `${key}@test.com`,
      });
    }
    return map;
  }),
}));

const PeerReviewAllocation = require('../../../models/peerReviewAllocation.model');
const Assignment = require('../../../models/Assignment');
const Submission = require('../../../models/Submission');
const service = require('../../../services/peerReview/peerReview.service');
const { resolveUsersByIds } = require('../../../services/peerReview/resolveUsers.service');

describe('peerReview.service (Phases 2–6)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PEER_REVIEWS_ENABLED = 'true';
  });

  it('rejects self-allocation', async () => {
    Assignment.findById.mockResolvedValue({
      _id: 'a1',
      peerReviews: true,
      rootAccountId: 'r1',
    });
    await expect(
      service.allocateManual({
        assignmentId: 'a1',
        assessorId: 'u1',
        revieweeId: 'u1',
      })
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/themselves/i) });
  });

  it('computeCompletion uses comment when no rubric', () => {
    expect(
      service.computeCompletion({
        allocation: { comments: [{ body: 'ok' }] },
        assignment: {},
      })
    ).toBe(true);
    expect(
      service.computeCompletion({
        allocation: { comments: [] },
        assignment: {},
      })
    ).toBe(false);
  });

  it('computeCompletion prefers rubric when assignment has rubric criteria', () => {
    expect(
      service.computeCompletion({
        allocation: { comments: [], rubricAssessment: { c1: 2 } },
        assignment: { rubric: { criteria: [{ id: 'c1' }] } },
      })
    ).toBe(true);
    expect(
      service.computeCompletion({
        allocation: { comments: [{ body: 'hi' }], rubricAssessment: {} },
        assignment: { rubric: { criteria: [{ id: 'c1' }] } },
      })
    ).toBe(false);
  });

  it('masks identities for anonymous student viewers', () => {
    const masked = service.maskAllocationForViewer(
      {
        user: { _id: 'u2', firstName: 'Bob', lastName: 'Lee', email: 'b@x.com' },
        assessor: { _id: 'u1', firstName: 'Ann', lastName: 'Kay', email: 'a@x.com' },
      },
      { viewerRole: 'student', anonymous: true }
    );
    expect(masked.user.firstName).toBe('Anonymous');
    expect(masked.assessor.firstName).toBe('Anonymous');
    expect(masked.user.email).toBeUndefined();
  });

  it('does not mask for teachers', () => {
    const row = {
      user: { _id: 'u2', firstName: 'Bob', lastName: 'Lee' },
      assessor: { _id: 'u1', firstName: 'Ann', lastName: 'Kay' },
    };
    const out = service.maskAllocationForViewer(row, { viewerRole: 'teacher', anonymous: true });
    expect(out.user.firstName).toBe('Bob');
  });

  it('allocateAutomatic skips when fewer than 2 submitters', async () => {
    Assignment.findById.mockResolvedValue({
      _id: 'a1',
      peerReviews: true,
      automaticPeerReviews: true,
      peerReviewCount: 1,
    });
    Submission.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([{ _id: 's1', student: 'u1' }]),
    });
    const result = await service.allocateAutomatic('a1');
    expect(result.skipped).toBe('insufficient_submitters');
    expect(PeerReviewAllocation.create).not.toHaveBeenCalled();
    expect(resolveUsersByIds).toHaveBeenCalled();
  });

  it('getInstructorPeerReviewBoard returns hydrated submitters', async () => {
    Submission.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { _id: 's1', student: 'u1', submittedAt: new Date() },
        { _id: 's2', student: 'u2', submittedAt: new Date() },
      ]),
    });
    PeerReviewAllocation.find.mockReturnValue({
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([]),
      select: jest.fn().mockReturnThis(),
    });
    const board = await service.getInstructorPeerReviewBoard('a1');
    expect(board.submitters).toHaveLength(2);
    expect(board.submitters[0]).toMatchObject({
      _id: expect.any(String),
      firstName: expect.any(String),
      lastName: expect.any(String),
    });
    expect(board.submittedPool[0].student).toMatchObject({
      _id: 'u1',
      firstName: expect.any(String),
    });
  });
});
