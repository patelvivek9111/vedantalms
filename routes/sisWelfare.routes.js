const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const c = require('../controllers/sisWelfare.controller');

/**
 * Student welfare. Routes let staff in; the service decides who sees what
 * (counsellors for notes, nurses and the Office for health, class scope for teachers).
 */
const router = express.Router();
const staff = [protect, authorize('admin', 'registrar', 'teacher')];
const office = [protect, authorize('admin', 'registrar')];

router.get('/welfare/me', staff, c.me);
router.get('/welfare/students', staff, c.findStudents);
router.get('/welfare/classes', staff, c.pickerClasses);
router.get('/welfare/classes/:classGroupId/students', staff, c.classStudents);
router.get('/welfare/staff', office, c.staff);
router.put('/welfare/staff', office, c.saveStaff);

router.get('/welfare/incidents', staff, c.incidents);
router.post('/welfare/incidents', staff, upload.array('files', 5), c.createIncident);
router.get('/welfare/incidents/:id/files/:fileId', staff, c.incidentFile);
router.patch('/welfare/incidents/:id', staff, c.updateIncident);
router.get('/welfare/students/:studentId/conduct', staff, c.conduct);

router.get('/welfare/counselling', staff, c.caseload);
router.get('/welfare/students/:studentId/counselling', staff, c.notes);
router.post('/welfare/students/:studentId/counselling', staff, c.createNote);
router.patch('/welfare/counselling/:id', staff, c.updateNote);

router.get('/welfare/health', staff, c.visits);
router.post('/welfare/health', staff, c.recordVisit);
router.get('/welfare/students/:studentId/health', staff, c.healthCard);

router.get('/welfare/early-warning', staff, c.earlyWarning);

module.exports = router;
