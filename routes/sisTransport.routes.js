const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisTransport.controller');

/** Transport, run by the Office. The bus itself uses /api/public/transport/track/:token. */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];

router.get('/transport/routes', office, c.routes);
router.post('/transport/routes', office, c.createRoute);
router.patch('/transport/routes/:id', office, c.updateRoute);
router.post('/transport/routes/:id/tracking-link', office, c.rotateToken);
router.get('/transport/routes/:id/roster', office, c.roster);
router.get('/transport/unseated', office, c.unseated);
router.post('/transport/seats', office, c.allocate);
router.post('/transport/seats/:id/remove', office, c.unallocate);

module.exports = router;
