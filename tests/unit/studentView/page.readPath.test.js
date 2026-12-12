/**
 * Phase 3 — page list/detail publish gates for Student View.
 */
jest.mock('../../../models/page.model', () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../../../models/module.model', () => ({
  findById: jest.fn(),
}));

const Page = require('../../../models/page.model');
const Module = require('../../../models/module.model');
const pageController = require('../../../controllers/page.controller');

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

describe('page read-path gates (Phase 3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('P3-T1: unpublished module yields empty pages for SV', async () => {
    Module.findById.mockResolvedValue({ _id: 'm1', published: false });
    const req = {
      params: { moduleId: '507f1f77bcf86cd799439011' },
      user: { role: 'student', isTestStudent: true },
      isStudentView: true,
    };
    const res = mockRes();
    await pageController.getPagesByModule(req, res);
    expect(res.body.data).toEqual([]);
    expect(Page.find).not.toHaveBeenCalled();
  });

  it('P3-T1: published module queries only published pages for SV', async () => {
    Module.findById.mockResolvedValue({ _id: 'm1', published: true });
    Page.find.mockResolvedValue([{ _id: 'p1', published: true, title: 'Open' }]);
    const req = {
      params: { moduleId: '507f1f77bcf86cd799439011' },
      user: { role: 'student', isTestStudent: true },
      isStudentView: true,
    };
    const res = mockRes();
    await pageController.getPagesByModule(req, res);
    expect(Page.find).toHaveBeenCalledWith({
      module: '507f1f77bcf86cd799439011',
      published: true,
    });
    expect(res.body.data).toHaveLength(1);
  });

  it('P3-T4: real student uses same published page filter', async () => {
    Module.findById.mockResolvedValue({ _id: 'm1', published: true });
    Page.find.mockResolvedValue([]);
    const req = {
      params: { moduleId: '507f1f77bcf86cd799439011' },
      user: { role: 'student' },
    };
    const res = mockRes();
    await pageController.getPagesByModule(req, res);
    expect(Page.find).toHaveBeenCalledWith({
      module: '507f1f77bcf86cd799439011',
      published: true,
    });
  });

  it('instructor lists all pages without published filter', async () => {
    Module.findById.mockResolvedValue({ _id: 'm1', published: false });
    Page.find.mockResolvedValue([{ _id: 'p-draft', published: false }]);
    const req = {
      params: { moduleId: '507f1f77bcf86cd799439011' },
      user: { role: 'teacher' },
    };
    const res = mockRes();
    await pageController.getPagesByModule(req, res);
    expect(Page.find).toHaveBeenCalledWith({
      module: '507f1f77bcf86cd799439011',
    });
  });

  it('P3-T1: getPageById 404 when page unpublished for SV', async () => {
    Page.findById.mockResolvedValue({
      _id: 'p1',
      published: false,
      module: '507f1f77bcf86cd799439011',
    });
    Module.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ published: true }),
      }),
    });
    const req = {
      params: { id: '507f1f77bcf86cd799439011' },
      user: { role: 'student', isTestStudent: true },
      isStudentView: true,
    };
    const res = mockRes();
    await pageController.getPageById(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('P3-T3: getPageById allows published page under published module in SV', async () => {
    Page.findById.mockResolvedValue({
      _id: 'p1',
      published: true,
      title: 'Syllabus',
      module: '507f1f77bcf86cd799439011',
    });
    Module.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ published: true }),
      }),
    });
    const req = {
      params: { id: '507f1f77bcf86cd799439011' },
      user: { role: 'student', isTestStudent: true },
      isStudentView: true,
    };
    const res = mockRes();
    await pageController.getPageById(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.title).toBe('Syllabus');
  });
});
