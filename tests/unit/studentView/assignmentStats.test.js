/**
 * Phase 4 — getAssignmentStats excludes Test Student (unit with mocks).
 */
jest.mock('../../../models/Assignment', () => ({ findById: jest.fn() }));
jest.mock('../../../models/Submission', () => ({ find: jest.fn() }));

const Assignment = require('../../../models/Assignment');
const Submission = require('../../../models/Submission');
const assignmentController = require('../../../controllers/assignment.controller');

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('getAssignmentStats Test Student exclusion (P4-T4)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ignores Test Student grades in average', async () => {
    Assignment.findById.mockResolvedValue({
      _id: 'a1',
      dueDate: new Date('2026-02-01'),
      isTimedQuiz: false,
      questions: [],
    });
    Submission.find.mockReturnValue({
      populate: jest.fn().mockReturnValue({
        populate: jest.fn().mockResolvedValue([
          {
            submittedAt: new Date(),
            grade: 40,
            student: { firstName: 'Real', lastName: 'S', isTestStudent: false },
            answers: {},
          },
          {
            submittedAt: new Date(),
            grade: 100,
            student: { firstName: 'Test', lastName: 'Student', isTestStudent: true },
            answers: {},
          },
        ]),
      }),
    });

    const res = mockRes();
    await assignmentController.getAssignmentStats(
      { params: { id: 'a1' }, user: { role: 'teacher' } },
      res
    );

    expect(res.body.stats.totalStudents).toBe(1);
    expect(res.body.stats.averageGrade).toBe(40);
    expect(res.body.stats.submittedCount).toBe(1);
  });
});
