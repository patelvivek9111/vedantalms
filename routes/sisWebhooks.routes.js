const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisWebhooks.controller');

/** Outgoing webhooks and the OneRoster export. School admin only. */
const router = express.Router();
const admin = [protect, authorize('admin')];

router.get('/webhooks/events', admin, c.events);
router.get('/webhooks', admin, c.list);
router.post('/webhooks', admin, c.create);
router.patch('/webhooks/:id', admin, c.update);
router.delete('/webhooks/:id', admin, c.remove);
router.post('/webhooks/:id/secret', admin, c.rotate);
router.post('/webhooks/:id/test', admin, c.test);
router.get('/webhooks/:id/deliveries', admin, c.deliveries);

router.get('/oneroster.zip', admin, c.oneRoster);

module.exports = router;
