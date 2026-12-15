const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisParent.controller');

/** Staff side of the parent app: replying to parents, and the Office giving parents a login. */
const router = express.Router();
const staff = [protect, authorize('teacher', 'admin', 'registrar')];
const office = [protect, authorize('admin', 'registrar')];

router.get('/parent-messages', staff, c.staffThreads);
router.post('/parent-messages/:threadId', staff, c.staffReply);
router.patch('/parent-messages/:threadId', staff, c.staffUpdate);
router.post('/guardians/:guardianId/app-access', office, c.grantAccess);
router.delete('/guardians/:guardianId/app-access', office, c.revokeAccess);

module.exports = router;
