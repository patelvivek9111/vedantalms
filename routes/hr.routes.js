const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/hrStaff.controller');
const pay = require('../controllers/payroll.controller');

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

// Payroll: the service lets in the accountant and the admin only (staff get /payslips/mine).
router.get('/payslips/mine', staff, pay.mine);
router.get('/payslips/letterhead', staff, pay.letterhead);
router.get('/payroll/settings', staff, pay.settings);
router.put('/payroll/settings', staff, pay.saveSettings);
router.get('/payroll/suggest', staff, pay.suggest);
router.get('/payroll/structures', staff, pay.structures);
router.post('/payroll/structures', staff, pay.saveStructure);
router.get('/payroll/runs', staff, pay.runs);
router.post('/payroll/runs', staff, pay.startRun);
router.get('/payroll/runs/:id', staff, pay.run);
router.post('/payroll/runs/:id/lock', staff, pay.lock);
router.post('/payroll/runs/:id/paid', staff, pay.paid);
router.get('/payroll/runs/:id/bank-file', staff, pay.bankFile);
router.get('/payroll/runs/:id/pf-file', staff, pay.pfFile);
router.get('/payroll/runs/:id/esi-file', staff, pay.esiFile);
router.get('/payroll/runs/:id/register-file', staff, pay.registerFile);
router.patch('/payroll/payslips/:id', staff, pay.adjust);

module.exports = router;
