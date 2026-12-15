const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const c = require('../controllers/sisStudentFiles.controller');

/**
 * Student papers, photo, change history and siblings. Mounted before the Office-only people
 * routes because the photo is also shown to the student's teachers, the student and parents;
 * the service decides who sees what.
 */
const router = express.Router();
const office = [protect, authorize('admin', 'registrar')];

router.get('/students/:id/photo', protect, c.photo);
router.post('/students/:id/photo', office, upload.single('photo'), c.setPhoto);
router.delete('/students/:id/photo', office, c.removePhoto);
router.get('/students/:id/documents', office, c.documents);
router.post('/students/:id/documents', office, upload.single('file'), c.addDocument);
router.patch('/student-documents/:docId', office, c.updateDocument);
router.delete('/student-documents/:docId', office, c.removeDocument);
router.get('/student-documents/:docId/file', office, c.documentFile);
router.get('/students/:id/history', office, c.history);
router.get('/students/:id/siblings', office, c.siblings);

module.exports = router;
