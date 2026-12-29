const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisAdmissions.controller');

const router = express.Router();

// School admin and full Office staff.
router.use(protect, authorize('admin', 'registrar'));

router.get('/cycles', c.listCycles);
router.post('/cycles', c.createCycle);
router.patch('/cycles/:id', c.updateCycle);
router.get('/cycles/:id/seats', c.seatMatrix);
router.get('/cycles/:id/funnel', c.funnel);

router.get('/applications', c.listApplications);
router.post('/applications', c.createApplication);
router.get('/applications/:id', c.getApplication);
router.patch('/applications/:id', c.updateApplication);
router.post('/applications/:id/documents', c.setDocument);
router.post('/applications/:id/notes', c.addNote);
router.post('/applications/:id/stage', c.moveStage);
router.get('/applications/:id/admit-plan', c.admitPlan);
router.post('/applications/:id/enroll', c.enroll);

module.exports = router;
