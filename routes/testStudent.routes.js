const express = require('express');
const router = express.Router({ mergeParams: true });
const { protect } = require('../middleware/auth');
const studentViewController = require('../controllers/studentView.controller');

/**
 * Test Student maintenance (Canvas CAP-009 Reset).
 * Mounted at /api/courses/:id/test_student
 * Flag-gated inside controller/service.
 *
 * Auth: course instructor/admin/TA (via canManageStudentView).
 * Student View session may be active or inactive.
 */
router.post('/reset', protect, studentViewController.resetTestStudent);

module.exports = router;
