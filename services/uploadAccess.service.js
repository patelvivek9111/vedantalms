/**
 * Checks on the metadata a client sends with an upload (category, courseId, assignmentId).
 *
 * Without these, any signed-in user could attach a file to a course they are not in
 * (and use up that course's storage quota), or pick a category that the server reserves
 * for its own files, such as 'profile', which fileAccess lets any signed-in user read.
 *
 * Denials follow COURSE_ACCESS_MODE like the other course checks: logged in "log" mode
 * (the default), blocked in "enforce" mode. A malformed id is always a 400.
 */
const mongoose = require('mongoose');
const Course = require('../models/course.model');
const { resolveCourseForAssignment } = require('./fileLifecycle.service');
const { enforceCourseAccess, getMode } = require('./courseAccess.service');

// Categories created only by server code, never by a user upload.
const RESERVED_UPLOAD_CATEGORIES = new Set(['profile', 'grade-export', 'transcript', 'system']);

function logOrBlock(req, res, route, reason, status, message) {
  const mode = getMode();
  if (mode === 'off') return false;
  const entry = {
    event: 'upload_access.denied',
    mode,
    route,
    reason,
    userId: req.user && String(req.user._id),
    role: req.user && req.user.role,
    requestId: req.requestId,
  };
  if (req.log && typeof req.log.warn === 'function') req.log.warn(entry, 'upload_access.denied');
  else console.warn(JSON.stringify(entry));
  if (mode !== 'enforce') return false;
  res.status(status).json({ success: false, message });
  return true;
}

/**
 * Returns true when a response has been sent and the caller must stop.
 */
async function checkUploadMetadata(req, res, { category, courseId, assignmentId }, route) {
  for (const [name, value] of [['courseId', courseId], ['assignmentId', assignmentId]]) {
    if (value && !mongoose.isValidObjectId(String(value))) {
      res.status(400).json({ success: false, message: `Invalid ${name}` });
      return true;
    }
  }

  if (category && RESERVED_UPLOAD_CATEGORIES.has(String(category))) {
    if (logOrBlock(req, res, route, `reserved_category:${category}`, 400, 'This file category cannot be uploaded directly')) {
      return true;
    }
  }

  let course = null;
  if (courseId) {
    course = await Course.findById(courseId).select('instructor teachingAssistants students rootAccountId').lean();
    if (!course) {
      if (logOrBlock(req, res, route, 'course_not_found', 404, 'Course not found')) return true;
    }
  }

  if (assignmentId) {
    const assignmentCourse = await resolveCourseForAssignment(assignmentId);
    if (!assignmentCourse) {
      if (logOrBlock(req, res, route, 'assignment_not_found', 404, 'Assignment not found')) return true;
    } else if (course && String(assignmentCourse._id) !== String(course._id)) {
      if (logOrBlock(req, res, route, 'assignment_course_mismatch', 400, 'Assignment does not belong to this course')) {
        return true;
      }
    } else if (!course) {
      course = assignmentCourse;
    }
  }

  if (course && enforceCourseAccess(req, res, course, 'member', route)) return true;
  return false;
}

module.exports = { checkUploadMetadata, RESERVED_UPLOAD_CATEGORIES };
