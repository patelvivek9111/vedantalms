const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisAttendance.controller');

const router = express.Router();

const staff = [protect, authorize('teacher', 'teaching_assistant', 'admin', 'registrar')];
const office = [protect, authorize('admin', 'registrar')];

// Registers: the service checks the teacher is the class teacher or teaches that period.
router.get('/my-classes', staff, c.myClasses);
router.get('/classes/:id', staff, c.getRegister);
router.put('/classes/:id', staff, c.saveRegister);
router.get('/classes/:id/month', staff, c.classMonth);

router.get('/leave', staff, c.listLeave);
router.post('/leave', staff, c.requestLeave);
router.patch('/leave/:id', staff, c.decideLeave);

// School-wide reports: Office only.
router.get('/today', office, c.schoolDay);
router.get('/low', office, c.lowAttendance);
router.get('/students/:studentId', office, c.studentSummary);

module.exports = router;
