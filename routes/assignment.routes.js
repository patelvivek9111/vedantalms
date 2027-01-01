const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const assignmentController = require('../controllers/assignment.controller');
const { protect, authorize } = require('../middleware/auth');
const { requireCourseStaff, checkCourseAccess, assignmentParam, moduleParam, fromParam, courseOfModule } = require('../middleware/courseStaff');
const upload = require('../middleware/upload');

// The course a new assignment is being put in: both must be the teacher's own.
const newAssignmentModule = (req) => courseOfModule(req.body?.moduleId);
const groupSetCourse = async (id) =>
  mongoose.isValidObjectId(id)
    ? (await mongoose.model('GroupSet').findById(id).select('course').lean())?.course || null
    : null;
const newAssignmentGroupSet = (req) => groupSetCourse(req.body?.groupSet);
const { toggleAssignmentPublish, getUngradedAssignmentsTodo, getStudentAssignmentsDueThisWeek, getAllItemsDueThisWeek } = require('../controllers/assignment.controller');
const rateLimit = require('express-rate-limit');

const quizAttemptLimiter = rateLimit({
  // For each student, not each address: a whole class hands in from one college network.
  keyGenerator: (req) => String(req.user._id),
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many quiz attempt requests. Please retry shortly.' },
});

// Create assignment (teacher/admin only)
router.post('/', protect, authorize(['teacher', 'admin']), upload.array('attachments', 5), requireCourseStaff(newAssignmentModule), requireCourseStaff(newAssignmentGroupSet), assignmentController.createAssignment);

// Get all assignments for a module
router.get('/module/:moduleId', protect, checkCourseAccess(moduleParam('moduleId')), assignmentController.getModuleAssignments);

// All module assignments for a course in one round-trip (must stay above /:id)
router.get('/course/:courseId/module-assignments', protect, checkCourseAccess(fromParam('courseId')), assignmentController.getCourseModuleAssignmentsBulk);

// Timed quiz attempt lifecycle (must stay above /:id)
router.post('/:id/quiz/start', protect, authorize(['student']), quizAttemptLimiter, assignmentController.startTimedQuizAttempt);
router.get('/:id/quiz/attempt', protect, authorize(['student']), quizAttemptLimiter, assignmentController.getTimedQuizAttempt);
router.post('/:id/quiz/heartbeat', protect, authorize(['student']), quizAttemptLimiter, assignmentController.heartbeatTimedQuizAttempt);

// To-Do routes must be defined above generic /:id routes.
router.get('/todo/ungraded', protect, getUngradedAssignmentsTodo);
router.get('/todo/due', protect, getStudentAssignmentsDueThisWeek);
router.get('/todo/due-all', protect, getAllItemsDueThisWeek);

// Bulk metadata for dashboard widgets (must stay above /:id)
router.get('/metadata/bulk', protect, assignmentController.getAssignmentMetadataBulk);

// Get a single assignment
router.get('/:id', protect, assignmentController.getAssignment);

// Update an assignment (teacher/admin only)
router.put('/:id', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), upload.array('attachments', 5), assignmentController.updateAssignment);

// Delete an assignment (teacher/admin only)
router.delete('/:id', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), assignmentController.deleteAssignment);

// Toggle assignment publish status (teacher/admin only)
router.patch('/:id/publish', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), toggleAssignmentPublish);

// Manual Canvas-style lock / unlock (teacher/admin only)
router.post('/:id/lock', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), assignmentController.lockAssignment);
router.post('/:id/unlock', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), assignmentController.unlockAssignment);

// Get all group assignments for a group set
router.get('/groupset/:groupSetId', protect, assignmentController.getGroupSetAssignments);

// Get all group assignments for a course
router.get('/course/:courseId/group-assignments', protect, checkCourseAccess(fromParam('courseId')), assignmentController.getCourseGroupAssignments);

// Get assignment statistics (teacher/admin only)
router.get('/:id/stats', protect, authorize(['teacher', 'admin']), requireCourseStaff(assignmentParam('id')), assignmentController.getAssignmentStats);

// Canvas-style Peer Reviews (nested under assignment)
router.use('/:id/peer_reviews', require('./peerReview.routes'));

module.exports = router; 