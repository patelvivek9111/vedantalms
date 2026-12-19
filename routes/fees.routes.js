const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisFees.controller');

/** The fees desk. Accountants and the school admin run it; Office staff can look. */
const router = express.Router();
const read = [protect, authorize('accountant', 'admin', 'registrar')];
const write = [protect, authorize('accountant', 'admin')];

router.get('/summary', read, c.summary);
router.get('/gateway', read, c.gatewayStatus);
router.get('/online-to-check', read, c.onlineToCheck);
router.post('/online-to-check/:id/record', write, c.onlineRetry);
router.post('/online-to-check/:id/refunded', write, c.onlineRefunded);
router.get('/students', read, c.students);
router.get('/classes', read, c.classes);
router.get('/settings', read, c.settings);
router.put('/settings', write, c.saveSettings);

router.get('/opening-dues/template', write, c.openingDuesTemplate);
router.post('/opening-dues/import', write, c.importOpeningDues);

router.get('/heads', read, c.heads);
router.post('/heads', write, c.createHead);
router.patch('/heads/:id', write, c.updateHead);

router.get('/structures', read, c.structures);
router.post('/structures', write, c.createStructure);
router.patch('/structures/:id', write, c.updateStructure);
router.post('/structures/:id/apply', write, c.applyStructure);

router.get('/concessions', read, c.concessions);
router.post('/concessions', write, c.addConcession);
router.post('/concessions/:id/end', write, c.endConcession);
router.get('/siblings', read, c.siblings);
router.post('/siblings/apply', write, c.applySiblings);

router.post('/charges', write, c.addCharge);
router.post('/bills/:id/cancel', write, c.cancelDemand);
router.post('/bills/:id/waive', write, c.waive);

router.get('/payments', read, c.payments);
router.post('/payments', write, c.collect);
router.get('/payments/:id', read, c.receipt);
router.post('/payments/:id/void', write, c.voidPayment);

router.get('/dues', read, c.dues);
router.post('/reminders', write, c.remind);
router.get('/students/:studentId/ledger', read, c.ledger);
router.post('/students/:studentId/hold', write, c.setHold);
router.get('/export/tally', write, c.tally);

module.exports = router;
