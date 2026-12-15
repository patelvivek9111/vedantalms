const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisExams.controller');

/** Exams and report cards. Subject and class-teacher checks happen in the service. */
const router = express.Router();
const staff = [protect, authorize('teacher', 'admin', 'registrar')];
const office = [protect, authorize('admin', 'registrar')];

router.get('/exam-settings', staff, c.settings);
router.put('/exam-settings', office, c.saveSettings);

router.get('/exams', staff, c.list);
router.post('/exams', office, c.create);
router.get('/exams/my-sheets', staff, c.mySheets);
router.patch('/exams/:id', office, c.update);
router.post('/exams/:id/status', office, c.setStatus);
router.get('/exams/:id/progress', office, c.progress);
router.get('/exams/:id/marks/:classSubjectId', staff, c.getSheet);
router.put('/exams/:id/marks/:classSubjectId', staff, c.saveSheet);

router.get('/classes/:classGroupId/assessments', staff, c.classAssessments);
router.put('/students/:studentId/assessment', staff, c.saveAssessment);
router.get('/students/:studentId/report-card', staff, c.reportCard);
router.get('/classes/:classGroupId/results', staff, c.classResults);
router.get('/classes/:classGroupId/promotion', office, c.promotionPreview);
router.post('/classes/:classGroupId/promotion', office, c.promote);

module.exports = router;
