const {
  evaluateCourseAccess,
  enforceCourseAccess,
  getMode,
  resetCourseAccessStats,
  getCourseAccessStats,
} = require('../../../services/courseAccess.service');

const SCHOOL_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SCHOOL_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

const course = {
  _id: 'c0000000000000000000000c',
  instructor: 'i0000000000000000000000i',
  teachingAssistants: ['t0000000000000000000000t'],
  students: ['s0000000000000000000000s'],
  rootAccountId: SCHOOL_A,
};

const reqFor = (user, rootAccountId = SCHOOL_A) => ({
  user: { rootAccountId: SCHOOL_A, ...user },
  rootAccountId,
});

function mockRes() {
  return {
    statusCode: null,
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
}

describe('courseAccess.service evaluateCourseAccess', () => {
  it('allows the instructor and TA at staff level', () => {
    expect(evaluateCourseAccess(reqFor({ _id: course.instructor, role: 'teacher' }), course, 'staff').allowed).toBe(true);
    expect(
      evaluateCourseAccess(reqFor({ _id: course.teachingAssistants[0], role: 'teaching_assistant' }), course, 'staff').allowed
    ).toBe(true);
  });

  it('denies another teacher at the same school', () => {
    const d = evaluateCourseAccess(reqFor({ _id: 'x0000000000000000000000x', role: 'teacher' }), course, 'staff');
    expect(d).toEqual({ allowed: false, reason: 'not_course_staff' });
  });

  it('allows same-school admin, registrar and department_admin', () => {
    for (const role of ['admin', 'registrar', 'department_admin']) {
      expect(evaluateCourseAccess(reqFor({ _id: 'x', role }), course, 'staff').allowed).toBe(true);
    }
  });

  it('denies an admin from another school (cross_tenant)', () => {
    const d = evaluateCourseAccess(
      { user: { _id: 'x', role: 'admin', rootAccountId: SCHOOL_B }, rootAccountId: SCHOOL_B },
      course,
      'staff'
    );
    expect(d).toEqual({ allowed: false, reason: 'cross_tenant' });
  });

  it('always allows platform_admin', () => {
    const d = evaluateCourseAccess(
      { user: { _id: 'p', role: 'platform_admin', rootAccountId: SCHOOL_B }, rootAccountId: SCHOOL_B },
      course,
      'staff'
    );
    expect(d.allowed).toBe(true);
  });

  it('allows enrolled students (incl. Test Student) at member level only', () => {
    const student = reqFor({ _id: course.students[0], role: 'student' });
    expect(evaluateCourseAccess(student, course, 'member').allowed).toBe(true);
    expect(evaluateCourseAccess(student, course, 'staff').allowed).toBe(false);
  });

  it('denies students not on the roster', () => {
    const d = evaluateCourseAccess(reqFor({ _id: 'z0000000000000000000000z', role: 'student' }), course, 'member');
    expect(d).toEqual({ allowed: false, reason: 'not_course_member' });
  });

  it('handles populated ids', () => {
    const populated = { ...course, instructor: { _id: course.instructor }, students: [{ _id: course.students[0] }] };
    expect(evaluateCourseAccess(reqFor({ _id: course.instructor, role: 'teacher' }), populated, 'staff').allowed).toBe(true);
    expect(evaluateCourseAccess(reqFor({ _id: course.students[0], role: 'student' }), populated, 'member').allowed).toBe(true);
  });
});

describe('courseAccess.service enforceCourseAccess modes', () => {
  const previous = process.env.COURSE_ACCESS_MODE;
  let warn;

  beforeEach(() => {
    resetCourseAccessStats();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    if (previous === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previous;
  });

  const outsider = () => reqFor({ _id: 'x0000000000000000000000x', role: 'teacher' });

  it('defaults to enforce mode, also for a mistyped value', () => {
    delete process.env.COURSE_ACCESS_MODE;
    expect(getMode()).toBe('enforce');
    const res = mockRes();
    expect(enforceCourseAccess(outsider(), res, course, 'staff', 'test.route')).toBe(true);
    expect(res.statusCode).toBe(403);
    process.env.COURSE_ACCESS_MODE = 'enfroce';
    expect(getMode()).toBe('enforce');
  });

  it('log mode logs but never blocks', () => {
    process.env.COURSE_ACCESS_MODE = 'log';
    expect(getMode()).toBe('log');
    const res = mockRes();
    expect(enforceCourseAccess(outsider(), res, course, 'staff', 'test.route')).toBe(false);
    expect(res.statusCode).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({
      event: 'course_access.denied',
      mode: 'log',
      route: 'test.route',
      reason: 'not_course_staff',
    });
    expect(getCourseAccessStats()).toMatchObject({ denied: 1, enforced: 0, byRoute: { 'test.route': 1 } });
  });

  it('enforce mode returns 403 for same-school denial and 404 for cross-tenant', () => {
    process.env.COURSE_ACCESS_MODE = 'enforce';
    const res = mockRes();
    expect(enforceCourseAccess(outsider(), res, course, 'staff', 'test.route')).toBe(true);
    expect(res.statusCode).toBe(403);

    const res2 = mockRes();
    const other = { user: { _id: 'x', role: 'admin', rootAccountId: SCHOOL_B }, rootAccountId: SCHOOL_B };
    expect(enforceCourseAccess(other, res2, course, 'staff', 'test.route')).toBe(true);
    expect(res2.statusCode).toBe(404);
  });

  it('enforce mode lets allowed users through untouched', () => {
    process.env.COURSE_ACCESS_MODE = 'enforce';
    const res = mockRes();
    expect(enforceCourseAccess(reqFor({ _id: course.instructor, role: 'teacher' }), res, course, 'staff', 't')).toBe(false);
    expect(res.statusCode).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('off mode skips checks entirely', () => {
    process.env.COURSE_ACCESS_MODE = 'off';
    const res = mockRes();
    expect(enforceCourseAccess(outsider(), res, course, 'staff', 't')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
