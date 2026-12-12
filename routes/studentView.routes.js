const express = require('express');
const router = express.Router({ mergeParams: true });
const { protect } = require('../middleware/auth');
const studentViewController = require('../controllers/studentView.controller');

/**
 * Course-scoped Student View (Canvas CAP-009).
 * Mounted at /api/courses/:id/student_view
 * Flag-gated inside controller/service (403 when STUDENT_VIEW_ENABLED is off).
 */
router.get('/', protect, studentViewController.getStatus);
router.post('/', protect, studentViewController.enter);
router.delete('/', protect, studentViewController.leave);

module.exports = router;