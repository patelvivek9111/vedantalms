const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisCollege.controller');

/**
 * College academics. Students reach their own records only (checked in the services);
 * course teachers enter marks only for their own courses.
 */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];
const staff = [protect, authorize('teacher', 'admin', 'registrar')];
const selfOrOffice = [protect, authorize('student', 'admin', 'registrar')];

router.get('/college/me', protect, authorize('student'), c.me);
router.get('/college/my-courses', staff, c.myCourses);

router.get('/college/catalog', [protect, authorize('student', 'teacher', 'admin', 'registrar')], c.catalog);
router.post('/college/catalog', office, c.createCourse);
router.patch('/college/catalog/:id', office, c.updateCourse);
router.get('/college/programs', office, c.programs);
router.get('/college/programs/:programId/structure', office, c.structure);
router.put('/college/programs/:programId/structure', office, c.saveStructure);

router.get('/college/semester-end', office, c.semesterEnd);
router.get('/college/semester-end/:termId/:programId/:semester', office, c.semesterGroup);
router.post('/college/semester-end/:termId/:programId/:semester', office, c.decideSemester);
router.post('/college/semester-end/:termId/students/:studentId/undo', office, c.undoSemester);
router.post('/college/placements', office, c.placeStudents);

router.get('/college/terms/:termId/registrations', office, c.termRegistrations);
router.post('/college/registrations/:id/approve', office, c.approveRegistration);
router.post('/college/registrations/:id/enroll', office, c.enrollRegistration);
router.get('/college/students/:studentId/terms/:termId/registration', selfOrOffice, c.registration);
router.post('/college/students/:studentId/terms/:termId/registration', selfOrOffice, c.changeRegistration);
router.post('/college/students/:studentId/terms/:termId/registration/submit', selfOrOffice, c.submitRegistration);
router.post('/college/students/:studentId/audit', selfOrOffice, c.audit);
router.get('/college/students/:studentId/results', selfOrOffice, c.studentResults);

router.get('/college/exams', [protect, authorize('student', 'teacher', 'admin', 'registrar')], c.exams);
router.post('/college/exams', office, c.createExam);
router.patch('/college/exams/:id', office, c.updateExam);
router.post('/college/exams/:id/status', office, c.examStatus);
router.get('/college/exams/:id/forms', office, c.forms);
router.get('/college/exams/:id/students/:studentId/form', selfOrOffice, c.formPreview);
router.post('/college/exams/:id/students/:studentId/form', selfOrOffice, c.submitForm);
router.post('/college/forms/:formId/decide', office, c.decideForm);
router.get('/college/forms/:formId/hall-ticket', selfOrOffice, c.hallTicket);
router.post('/college/exams/:id/seating', office, c.seating);
router.get('/college/exams/:id/marks/:courseCode', staff, c.marks);
router.put('/college/exams/:id/marks/:courseCode', staff, c.saveMarks);
router.post('/college/exams/:id/moderate', office, c.moderate);
router.get('/college/exams/:id/results', office, c.examResults);
router.get('/college/exams/:id/abc', office, c.abc);
router.post('/college/exams/:id/abc/uploaded', office, c.abcUploaded);
router.get('/college/exams/:id/nad', office, c.nad);

module.exports = router;
