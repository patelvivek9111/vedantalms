const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisPeople.controller');

const router = express.Router();

// School admin and full Office staff only. Branch-limited office staff are not
// included until branch scoping for SIS records is built.
router.use(protect, authorize('admin', 'registrar'));

router.get('/students', c.listStudents);
router.get('/students/import-template', c.importTemplate);
router.post('/students/import', c.importStudents);
router.get('/students/without-record', c.listWithoutRecord);
router.post('/students/from-logins', c.createFromLogins);
router.post('/students/end-left-access', c.endLeftAccess);
router.post('/students', c.createStudent);
router.get('/students/:id', c.getStudent);
router.patch('/students/:id', c.updateStudent);
router.post('/students/:id/login', c.grantStudentLogin);
router.post('/students/:id/login/resend', c.resendStudentPasswordLink);
router.post('/students/:id/guardians', c.addGuardian);
router.post('/students/:id/consents', c.recordConsent);
router.patch('/guardians/:id', c.updateGuardian);
router.patch('/guardian-links/:linkId', c.updateGuardianLink);
router.delete('/guardian-links/:linkId', c.removeGuardianLink);

module.exports = router;
