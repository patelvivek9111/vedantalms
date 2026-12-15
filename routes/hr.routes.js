const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/hrStaff.controller');

/** Staff records, register, leave and appraisals. Routes let staff in; the service decides who sees what. */
const router = express.Router();
const staff = [protect, authorize('admin', 'registrar', 'accountant', 'teacher')];

router.get('/me', staff, c.me);
router.get('/settings', staff, c.settings);
router.put('/settings', staff, c.saveSettings);

router.get('/staff', staff, c.list);
router.post('/staff', staff, c.create);
router.post('/staff/from-logins', staff, c.addMissing);
router.get('/staff/:id', staff, c.get);
router.patch('/staff/:id', staff, c.update);
router.post('/staff/:id/documents', staff, c.setDocument);
router.get('/staff/:id/month', staff, c.staffMonth);

router.get('/register', staff, c.register);
router.put('/register', staff, c.saveRegister);

router.get('/leave', staff, c.leave);
router.post('/leave', staff, c.requestLeave);
router.post('/leave/:id', staff, c.decideLeave);

router.get('/appraisals', staff, c.appraisals);
router.post('/appraisals/start', staff, c.startAppraisals);
router.patch('/appraisals/:id', staff, c.saveAppraisal);

module.exports = router;
