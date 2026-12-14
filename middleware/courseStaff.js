/**
 * Course-staff guard for write routes (access-audit gap 3).
 *
 * Routes that change a course or something inside it (modules, assignments,
 * enrollment requests, group sets, academic structure links) used to accept any
 * teacher or admin. A teacher who does not teach the course could archive it,
 * delete its modules or approve enrollment requests.
 *
 * This guard always applies, whatever COURSE_ACCESS_MODE says: those modes stage
 * read checks, while a write by someone who is not on the course's staff is never
 * legitimate. Allowed: the course instructor, its teaching assistants, the same
 * school's admin / registrar / department_admin roles, and platform admins.
 * Another school's course answers 404; same school but not staff answers 403.
 * A well-formed course id that cannot be found (it is missing, or belongs to
 * another school) answers 404. When the record (module, assignment) cannot be
 * found, or an id is malformed, the request continues, so the handler's own
 * 404 / 400 stays as it was.
 */
const mongoose = require('mongoose');
const { evaluateCourseAccess, enforceCourseAccess } = require('../services/courseAccess.service');

function idOf(value) {
  if (!value) return null;
  return String(value._id || value);
}

async function loadCourse(courseId, { withRoster = false } = {}) {
  if (!courseId || !mongoose.isValidObjectId(idOf(courseId))) return null;
  const Course = mongoose.model('Course');
  return Course.findById(idOf(courseId))
    .select(`instructor teachingAssistants rootAccountId accountId${withRoster ? ' students' : ''}`)
    .lean();
}

/** Course id for a module id. */
async function courseOfModule(moduleId) {
  if (!moduleId || !mongoose.isValidObjectId(idOf(moduleId))) return null;
  const mod = await mongoose.model('Module').findById(idOf(moduleId)).select('course').lean();
  return mod?.course || null;
}

/** Course id for an assignment id (module assignments and group assignments). */
async function courseOfAssignment(assignmentId) {
  if (!assignmentId || !mongoose.isValidObjectId(idOf(assignmentId))) return null;
  const asg = await mongoose
    .model('Assignment')
    .findById(idOf(assignmentId))
    .select('module groupSet')
    .lean();
  if (!asg) return null;
  if (asg.module) return courseOfModule(asg.module);
  if (asg.groupSet) {
    const set = await mongoose.model('GroupSet').findById(asg.groupSet).select('course').lean();
    return set?.course || null;
  }
  return null;
}

/**
 * Decide for a loaded course. Returns null when allowed, else { status, message }.
 */
function courseStaffDenial(req, course) {
  if (!course) return null;
  const decision = evaluateCourseAccess(req, course, 'staff');
  if (decision.allowed) return null;
  if (decision.reason === 'cross_tenant') return { status: 404, message: 'Not found', reason: decision.reason };
  return { status: 403, message: 'Not authorized for this course', reason: decision.reason };
}

function logDenial(req, route, course, denial) {
  const entry = {
    event: 'course_staff.denied',
    route,
    reason: denial.reason,
    userId: idOf(req.user),
    role: req.user?.role,
    courseId: idOf(course),
    requestId: req.requestId,
  };
  if (req.log && typeof req.log.warn === 'function') req.log.warn(entry, 'course_staff.denied');
  else console.warn(JSON.stringify(entry));
}

/**
 * Express middleware. `resolveCourseId(req)` returns the course id (or a promise of it).
 */
function requireCourseStaff(resolveCourseId, route) {
  return async (req, res, next) => {
    try {
      const courseId = await resolveCourseId(req);
      const course = await loadCourse(courseId);
      if (!course && courseId && mongoose.isValidObjectId(idOf(courseId))) {
        // A well-formed course id that this school cannot see (or that does not exist).
        return res.status(404).json({ success: false, message: 'Course not found' });
      }
      const denial = courseStaffDenial(req, course);
      if (!denial) return next();
      logDenial(req, route || `${req.method} ${req.baseUrl}${req.route?.path || ''}`, course, denial);
      return res.status(denial.status).json({ success: false, message: denial.message });
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Read guard (access-audit gap 6). Unlike requireCourseStaff this follows
 * COURSE_ACCESS_MODE: in "log" it only records who would be refused, in
 * "enforce" it answers 404 (other school) or 403, and "off" skips it. Reads are
 * rolled out through the modes so enforce mode can be tested on staging first.
 * level: 'member' (staff plus enrolled students) or 'staff'.
 */
function checkCourseAccess(resolveCourseId, level = 'member', route) {
  return async (req, res, next) => {
    try {
      const courseId = await resolveCourseId(req);
      const course = await loadCourse(courseId, { withRoster: level === 'member' });
      if (!course) return next();
      const name = route || `${req.method} ${req.baseUrl}${req.route?.path || ''}`;
      if (enforceCourseAccess(req, res, course, level, name)) return undefined;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

const fromParam = (name) => (req) => req.params[name];
const fromBody = (name) => (req) => req.body?.[name];
const moduleParam = (name) => (req) => courseOfModule(req.params[name]);
const assignmentParam = (name) => (req) => courseOfAssignment(req.params[name]);

module.exports = {
  requireCourseStaff,
  checkCourseAccess,
  courseStaffDenial,
  loadCourse,
  courseOfModule,
  courseOfAssignment,
  fromParam,
  fromBody,
  moduleParam,
  assignmentParam,
};
