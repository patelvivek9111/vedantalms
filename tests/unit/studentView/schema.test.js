const mongoose = require('mongoose');

describe('Student View schemas (Phase 0)', () => {
  it('Enrollment TYPES includes student_view without dropping legacy types (P0-T2)', () => {
    jest.resetModules();
    const Enrollment = mongoose.models.Enrollment || require('../../../models/enrollment.model');
    expect(Enrollment.TYPES).toContain('student_view');
    expect(Enrollment.TYPES).toContain('regular');
    expect(Enrollment.schema.paths.enrollmentType.enumValues).toContain('student_view');
  });

  it('User schema includes isTestStudent marker', () => {
    jest.resetModules();
    const User = mongoose.models.User || require('../../../models/user.model');
    expect(User.schema.paths.isTestStudent).toBeTruthy();
    expect(User.schema.paths.testStudentCourseId).toBeTruthy();
  });

  it('StudentViewSession model has required session fields', () => {
    jest.resetModules();
    const StudentViewSession =
      mongoose.models.StudentViewSession || require('../../../models/studentViewSession.model');
    expect(StudentViewSession.modelName).toBe('StudentViewSession');
    const paths = StudentViewSession.schema.paths;
    expect(paths.courseId).toBeTruthy();
    expect(paths.instructorUserId).toBeTruthy();
    expect(paths.testStudentUserId).toBeTruthy();
    expect(paths.active).toBeTruthy();
    expect(paths.enteredAt).toBeTruthy();
    expect(paths.leftAt).toBeTruthy();
  });
});
