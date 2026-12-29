const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisClasses.controller');

const router = express.Router();
// protect is on each route (not router.use) because this router shares the /api/sis prefix
// with the people routes, and unmatched requests should pass through untouched.

// Teachers see their own week and today's cover.
router.get('/timetable/me', protect, authorize('teacher', 'teaching_assistant', 'admin', 'registrar', 'student'), c.myTimetable);

// Everything else: School admin and full Office staff.
const office = [protect, authorize('admin', 'registrar')];

router.get('/teachers', office, c.listTeachers);
router.get('/classes', office, c.listClasses);
router.get('/class-levels', office, c.listClassLevels);
router.get('/unplaced-classes', office, c.listUnplacedClasses);
router.post('/classes', office, c.createClass);
router.post('/classes/bulk', office, c.createClassesBulk);
router.patch('/classes/:id', office, c.updateClass);
router.delete('/classes/:id', office, c.deleteClass);
router.get('/classes/:id/roster', office, c.classRoster);
router.get('/classes/:id/subjects', office, c.listSubjects);
router.get('/classes/:id/course-enrollment', office, c.courseStatus);
router.post('/classes/:id/course-enrollment', office, c.enrollClass);
router.post('/classes/:id/subjects', office, c.createSubject);
router.patch('/subjects/:subjectId', office, c.updateSubject);
router.delete('/subjects/:subjectId', office, c.deleteSubject);

router.get('/bell-schedules', office, c.listBellSchedules);
router.post('/bell-schedules', office, c.createBellSchedule);
router.patch('/bell-schedules/:id', office, c.updateBellSchedule);

router.get('/classes/:id/timetable', office, c.classTimetable);
router.put('/classes/:id/timetable', office, c.setSlot);
router.delete('/classes/:id/timetable', office, c.clearSlot);
router.post('/timetable/generate', office, c.generate);
router.get('/timetable/teacher/:teacherId', office, c.teacherTimetable);

router.get('/substitutions', office, c.coverNeeded);
router.get('/substitutions/free-teachers', office, c.freeTeachers);
router.post('/substitutions', office, c.assignSubstitute);
router.delete('/substitutions/:id', office, c.removeSubstitute);

module.exports = router;
