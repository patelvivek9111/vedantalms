const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisGovt.controller');

/** School profile and government returns: the Office only. */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];

router.get('/school-profile', office, c.profile);
router.put('/school-profile', office, c.saveProfile);
router.get('/govt/udise', office, c.udise);
router.get('/govt/cbse', office, c.cbse);
router.get('/govt/apaar', office, c.apaar);
router.put('/govt/apaar/:studentId', office, c.setApaar);
router.post('/govt/apaar/import', office, c.importApaar);

module.exports = router;
