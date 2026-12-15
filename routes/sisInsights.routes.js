const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisInsights.controller');

/** School overview dashboard and custom student reports. The service limits the accountant to money columns. */
const router = express.Router();
const who = [protect, authorize('admin', 'registrar', 'accountant')];

router.get('/insights/overview', who, c.overview);
router.get('/insights/report-fields', who, c.fields);
router.post('/insights/report', who, c.run);
router.post('/insights/report.csv', who, c.csv);
router.get('/insights/reports', who, c.saved);
router.post('/insights/reports', who, c.save);
router.patch('/insights/reports/:id', who, c.update);
router.delete('/insights/reports/:id', who, c.remove);

module.exports = router;
