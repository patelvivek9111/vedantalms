/**
 * Regression: sidebar-config must accept payloads that previously 400'd
 * (duplicate orders after drag; Mongo `_id` on studentVisibility subdoc).
 */
jest.mock('../../../models/course.model', () => ({
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));

const Course = require('../../../models/course.model');
const { updateSidebarConfig } = require('../../../controllers/course.controller');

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

describe('updateSidebarConfig validation', () => {
  const courseId = '6838791a0000000000000001';
  const instructorId = '6838791a0000000000000002';

  beforeEach(() => {
    jest.clearAllMocks();
    Course.findById.mockResolvedValue({
      _id: courseId,
      instructor: { toString: () => instructorId },
    });
    Course.findByIdAndUpdate.mockReturnValue({
      populate: jest.fn().mockReturnValue({
        populate: jest.fn().mockResolvedValue({
          _id: courseId,
          sidebarConfig: { items: [], studentVisibility: {} },
        }),
      }),
    });
  });

  it('accepts studentVisibility that includes Mongo subdoc _id (ignored)', async () => {
    const req = {
      params: { id: courseId },
      user: { id: instructorId, role: 'teacher' },
      body: {
        items: [
          { id: 'overview', label: 'Overview', visible: true, order: 0 },
          { id: 'assignments', label: 'Assignments', visible: true, order: 1 },
        ],
        studentVisibility: {
          overview: true,
          assignments: true,
          _id: '6b105a950c5e4c21bab23159',
        },
      },
    };
    const res = mockRes();
    await updateSidebarConfig(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    const setArg = Course.findByIdAndUpdate.mock.calls[0][1].$set;
    expect(setArg['sidebarConfig.studentVisibility']._id).toBeUndefined();
    expect(setArg['sidebarConfig.studentVisibility'].overview).toBe(true);
  });

  it('renormalizes duplicate item orders instead of 400', async () => {
    const req = {
      params: { id: courseId },
      user: { id: instructorId, role: 'teacher' },
      body: {
        items: [
          { id: 'overview', label: 'Overview', visible: true, order: 0 },
          { id: 'modules', label: 'Modules', visible: true, order: 0 },
          { id: 'pages', label: 'Pages', visible: true, order: 2 },
        ],
      },
    };
    const res = mockRes();
    await updateSidebarConfig(req, res);
    expect(res.statusCode).toBe(200);
    const items = Course.findByIdAndUpdate.mock.calls[0][1].$set['sidebarConfig.items'];
    expect(items.map((i) => i.order)).toEqual([0, 1, 2]);
  });
});
