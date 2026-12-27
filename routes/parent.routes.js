const express = require('express');
const welfare = require('../controllers/sisWelfare.controller');
const transport = require('../controllers/sisTransport.controller');
const campus = require('../controllers/sisCampus.controller');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisParent.controller');

/** The parent app API. Parents may call nothing else apart from sign-in and notifications. */
const router = express.Router();
router.use(protect, authorize('parent'));

router.get('/children', c.children);
router.get('/notices', c.notices);
const studentFiles = require('../controllers/sisStudentFiles.controller');
router.get('/children/:id/photo', studentFiles.photo);
const fees = require('../controllers/sisFees.controller');
router.get('/children/:studentId/fees', fees.parentFees);
router.get('/children/:studentId/fees/receipts/:receiptId', fees.parentReceipt);
router.post('/children/:studentId/fees/orders', fees.parentStartOrder);
router.post('/fees/verify', fees.parentVerify);
const exams = require('../controllers/sisExams.controller');
router.get('/children/:studentId/report-card', exams.parentReportCard);
router.get('/children/:studentId/conduct', welfare.parentConduct);
router.post('/children/:studentId/conduct/:incidentId/acknowledge', welfare.parentAcknowledge);
router.get('/children/:studentId/conduct/:incidentId/files/:fileId', welfare.parentIncidentFile);
router.get('/children/:studentId/transport', transport.parentTransport);
router.get('/children/:studentId/campus', campus.parentCampus);
router.post('/children/:studentId/out-pass', campus.parentLeave);
router.get('/children/:studentId/date-sheet', exams.parentDateSheet);
router.post('/notices/:id/read', c.readNotice);
router.get('/children/:studentId/attendance', c.attendance);
router.get('/children/:studentId/timetable', c.timetable);
router.get('/children/:studentId/homework', c.homework);
router.get('/children/:studentId/grades', c.grades);
router.get('/children/:studentId/courses', c.courses);
router.get('/children/:studentId/courses/:courseId/grades', c.courseGrades);
router.get('/children/:studentId/leave', c.leave);
router.post('/children/:studentId/leave', c.requestLeave);
router.post('/children/:studentId/leave/:leaveId/cancel', c.cancelLeave);
router.get('/children/:studentId/consents', c.consents);
router.post('/children/:studentId/consents', c.decideConsent);
router.get('/children/:studentId/messages', c.threads);
router.post('/children/:studentId/messages', c.startThread);
router.post('/children/:studentId/messages/:threadId', c.reply);
router.post('/children/:studentId/messages/:threadId/read', c.markRead);

module.exports = router;
