const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisYearEnd.controller');

/** Year end and leaving. Office only. */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];

router.get('/year-end', office, c.overview);
router.post('/year-end/classes', office, c.copyClasses);
router.get('/year-end/classes/:classGroupId', office, c.classDetail);
router.post('/year-end/classes/:classGroupId', office, c.decide);
router.post('/year-end/students/:studentId/undo', office, c.undo);

router.get('/students/:studentId/leaving', office, c.leaving);
router.post('/students/:studentId/leaving', office, c.leave);
router.post('/students/:studentId/leaving/preview', office, c.leavingPreview);
router.post('/students/:studentId/leaving/ask-accountant', office, c.askAccountant);

module.exports = router;
