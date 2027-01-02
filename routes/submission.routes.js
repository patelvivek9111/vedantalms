const express = require('express');
const router = express.Router();
const submissionController = require('../controllers/submission.controller');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const rateLimit = require('express-rate-limit');

const submitLimiter = rateLimit({
  // For each student, not each address: a whole class hands in from one college network.
  keyGenerator: (req) => String(req.user._id),
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many submission attempts. Please retry shortly.' },
});

// Create a submission (student only)
router.post('/', protect, authorize(['student']), submitLimiter, submissionController.createSubmission);

// Ensure draft for student_annotation DocViewer marking
router.post(
  '/student-annotation/draft',
  protect,
  authorize(['student']),
  submissionController.ensureStudentAnnotationDraft
);

// Get all submissions for an assignment (instructor only)
router.get('/assignment/:assignmentId', protect, authorize(['teacher', 'admin']), submissionController.getAssignmentSubmissions);

// Get all submissions for a student for a course (more specific route first)
router.get('/student/course/:courseId', protect, submissionController.getStudentSubmissionsForCourse);

// Get a student's submission for an assignment (less specific route after)
// Just the marks of a course's assignments, in one answer (class averages on the assignment list)
router.get('/course/:courseId/grades', protect, authorize(['teacher', 'admin']), submissionController.getCourseSubmissionGrades);

router.get('/student/:assignmentId', protect, submissionController.getStudentSubmission);

// Grade a submission (instructor only)
router.put('/:id', protect, authorize(['teacher', 'admin']), submissionController.gradeSubmission);
router.post('/:id/grade', protect, authorize(['teacher', 'admin']), submissionController.gradeSubmission);

// Read-only submission version history
router.get('/:id/versions', protect, submissionController.getSubmissionVersions);
router.get('/:id/timeline', protect, submissionController.getSubmissionTimeline);

// Create or update manual grade for offline assignment (instructor only)
router.post('/manual-grade', protect, authorize(['teacher', 'admin']), submissionController.createOrUpdateManualGrade);

// Delete a submission
router.delete('/:id', protect, submissionController.deleteSubmission);

module.exports = router; 