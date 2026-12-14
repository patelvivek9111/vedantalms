const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisCirculars.controller');

const router = express.Router();
const anyone = [protect, authorize('student', 'teacher', 'teaching_assistant', 'admin', 'registrar', 'department_admin')];
const writers = [protect, authorize('teacher', 'admin', 'registrar')];
const office = [protect, authorize('admin', 'registrar')];

// Reading: everyone signed in (parents read through /api/parent/notices).
router.get('/circulars/inbox', anyone, c.inbox);
router.post('/circulars/:id/read', anyone, c.markRead);

// Writing: the Office for anyone; class teachers for their own classes (checked in the service).
router.get('/circulars', writers, c.list);
router.post('/circulars', writers, c.create);
router.post('/circulars/preview', writers, c.preview);
router.patch('/circulars/:id', writers, c.update);
router.delete('/circulars/:id', writers, c.remove);
router.post('/circulars/:id/send', writers, c.send);
router.get('/circulars/:id/report', writers, c.report);

router.get('/message-templates', writers, c.listTemplates);
router.post('/message-templates', office, c.createTemplate);
router.patch('/message-templates/:id', office, c.updateTemplate);
router.delete('/message-templates/:id', office, c.deleteTemplate);

module.exports = router;
