const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendance.controller');
const { protect } = require('../middleware/auth');
const { checkCourseAccess, fromParam } = require('../middleware/courseStaff');

router.get('/courses/:courseId/attendance', protect, checkCourseAccess(fromParam('courseId'), 'staff'), attendanceController.getAttendance);
router.post('/courses/:courseId/attendance', protect, attendanceController.saveAttendance);
router.get('/courses/:courseId/attendance/stats', protect, checkCourseAccess(fromParam('courseId'), 'staff'), attendanceController.getAttendanceStats);
router.get('/courses/:courseId/attendance/student', protect, attendanceController.getStudentAttendance);
router.get('/courses/:courseId/attendance/percentages', protect, checkCourseAccess(fromParam('courseId'), 'staff'), attendanceController.getAttendancePercentages);

module.exports = router;
