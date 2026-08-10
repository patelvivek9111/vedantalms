const express = require('express');
const institutionDirectoryController = require('../controllers/institutionDirectory.controller');

const router = express.Router();

router.get('/search', institutionDirectoryController.search);
router.get('/:code', institutionDirectoryController.getByCode);

module.exports = router;
