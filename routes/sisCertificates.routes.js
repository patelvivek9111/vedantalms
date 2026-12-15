const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisCertificates.controller');

/** Certificates: the Office issues; only the school admin cancels (checked in the service). */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];

router.get('/certificates', office, c.list);
router.get('/certificates/:id', office, c.get);
router.post('/certificates/:id/cancel', office, c.cancel);
router.post('/students/:studentId/certificates', office, c.issue);

module.exports = router;
