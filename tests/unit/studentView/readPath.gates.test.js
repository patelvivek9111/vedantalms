/**
 * Phase 3 — list/detail publish gates for Student View vs real student vs instructor.
 */
jest.mock('../../../models/module.model', () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../../../models/Assignment', () => ({
  find: jest.fn(),
}));

const Module = require('../../../models/module.model');
const Assignment = require('../../../models/Assignment');
const moduleController = require('../../../controllers/module.controller');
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

function chainFind(result) {
  const lean = jest.fn().mockResolvedValue(result);
  const sort = jest.fn().mockReturnValue({
    populate: jest.fn().mockResolvedValue(result),
    lean,
    then: undefined,
  });
  // getModuleAssignments: find().populate().sort()
  const populate = jest.fn().mockReturnValue({
    sort: jest.fn().mockResolvedValue(result),
  });
  return {
    sort: jest.fn().mockReturnValue({
      populate: jest.fn().mockResolvedValue(result),
    }),
    populate,
    lean,
    select: jest.fn().mockReturnValue({ lean }),
  };
}

describe('Student View read-path gates (Phase 3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getModulesByCourse', () => {
    it('P3-T1: unpublished modules excluded for Test Student (SV)', async () => {
      const findMock = jest.fn().mockReturnValue(chainFind([]));
      Module.find = findMock;

      const req = {
        params: { courseId: '507f1f77bcf86cd799439011' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await moduleController.getModulesByCourse(req, res);

      expect(findMock).toHaveBeenCalledWith(
        expect.objectContaining({
          course: '507f1f77bcf86cd799439011',
          published: true,
        })
      );
    });

    it('P3-T3: published filter used so published modules remain queryable in SV', async () => {
      const published = [{ _id: 'm1', title: 'Week 1', published: true }];
      Module.find = jest.fn().mockReturnValue(chainFind(published));

      const req = {
        params: { courseId: '507f1f77bcf86cd799439011' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await moduleController.getModulesByCourse(req, res);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual(published);
      expect(Module.find).toHaveBeenCalledWith(
        expect.objectContaining({ published: true })
      );
    });

    it('P3-T4: real student uses the same published:true filter', async () => {
      Module.find = jest.fn().mockReturnValue(chainFind([]));
      const req = {
        params: { courseId: '507f1f77bcf86cd799439011' },
        user: { role: 'student', isTestStudent: false },
        isStudentView: false,
      };
      const res = mockRes();
      await moduleController.getModulesByCourse(req, res);
      expect(Module.find).toHaveBeenCalledWith(
        expect.objectContaining({ published: true })
      );
    });

    it('instructor after Leave sees all modules (no published filter)', async () => {
      Module.find = jest.fn().mockReturnValue(chainFind([]));
      const req = {
        params: { courseId: '507f1f77bcf86cd799439011' },
        user: { role: 'teacher' },
        isStudentView: false,
      };
      const res = mockRes();
      await moduleController.getModulesByCourse(req, res);
      expect(Module.find).toHaveBeenCalledWith({
        course: '507f1f77bcf86cd799439011',
      });
    });
  });

  describe('getModuleById', () => {
    it('P3-T1: unpublished module detail 404 for SV', async () => {
      Module.findById = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockResolvedValue({
            _id: 'm1',
            published: false,
            title: 'Hidden',
          }),
        }),
      });
      const req = {
        params: { id: '507f1f77bcf86cd799439011' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await moduleController.getModuleById(req, res);
      expect(res.statusCode).toBe(404);
    });

    it('P3-T3: published module detail ok for SV', async () => {
      Module.findById = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockResolvedValue({
            _id: 'm1',
            published: true,
            title: 'Visible',
          }),
        }),
      });
      const req = {
        params: { id: '507f1f77bcf86cd799439011' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await moduleController.getModuleById(req, res);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.title).toBe('Visible');
    });
  });

  describe('getModuleAssignments', () => {
    it('P3-T1: unpublished module yields empty assignment list for SV', async () => {
      Module.findById = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({ _id: 'm1', published: false }),
        }),
      });
      const req = {
        params: { moduleId: 'm1' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await assignmentController.getModuleAssignments(req, res);
      expect(res.body).toEqual([]);
      expect(Assignment.find).not.toHaveBeenCalled();
    });

    it('P3-T1: unpublished assignments excluded via query for SV', async () => {
      Module.findById = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({ _id: 'm1', published: true }),
        }),
      });
      Assignment.find = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockResolvedValue([{ _id: 'a1', published: true, totalPoints: 10 }]),
        }),
      });
      const req = {
        params: { moduleId: 'm1' },
        user: { role: 'student', isTestStudent: true },
        isStudentView: true,
      };
      const res = mockRes();
      await assignmentController.getModuleAssignments(req, res);
      expect(Assignment.find).toHaveBeenCalledWith(
        expect.objectContaining({
          module: 'm1',
          published: true,
          $or: expect.arrayContaining([
            { availableFrom: null },
            { availableFrom: { $lte: expect.any(Date) } },
          ]),
        })
      );
    });

    it('P3-T4: real student gets the same empty list for unpublished module', async () => {
      Module.findById = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({ _id: 'm1', published: false }),
        }),
      });
      const req = {
        params: { moduleId: 'm1' },
        user: { role: 'student' },
      };
      const res = mockRes();
      await assignmentController.getModuleAssignments(req, res);
      expect(res.body).toEqual([]);
    });

    it('instructor after Leave lists assignments without student publish filter', async () => {
      Assignment.find = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockResolvedValue([{ _id: 'a-draft', published: false }]),
        }),
      });
      const req = {
        params: { moduleId: 'm1' },
        user: { role: 'teacher' },
        isStudentView: false,
      };
      const res = mockRes();
      await assignmentController.getModuleAssignments(req, res);
      expect(Assignment.find).toHaveBeenCalledWith({ module: 'm1' });
      expect(Module.findById).not.toHaveBeenCalled();
    });
  });

});
