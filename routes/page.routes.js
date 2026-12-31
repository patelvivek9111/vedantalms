const express = require('express');
const router = express.Router();
const { check } = require('express-validator');
const { protect, authorize } = require('../middleware/auth');
const { checkCourseAccess, moduleParam, fromParam } = require('../middleware/courseStaff');
const upload = require('../middleware/upload');
const { createPage, getPagesByModule, getPageById, updatePage, getPagesByGroupSet, deletePage } = require('../controllers/page.controller');
const Page = require('../models/page.model');
const Module = require('../models/module.model');
const { treatAsStudent, studentModuleQuery } = require('../services/studentView/visibility.service');

// Validation middleware
const pageValidation = [
  check('title').trim().notEmpty().withMessage('Title is required'),
  check('content').notEmpty().withMessage('Content is required'),
  check(['module', 'groupSet']).custom((value, { req }) => {
    if (!req.body.module && !req.body.groupSet) {
      throw new Error('Either module or groupSet is required');
    }
    return true;
  })
];

router.post('/', protect, authorize('teacher', 'admin'), upload.array('attachments'), pageValidation, createPage);
router.get('/view/:id', protect, getPageById);
router.get('/:moduleId', protect, checkCourseAccess(moduleParam('moduleId')), getPagesByModule);
router.put('/:id', protect, authorize('teacher', 'admin'), upload.array('attachments'), updatePage);
router.delete('/:id', protect, authorize('teacher', 'admin'), deletePage);

// Get all pages for a course
router.get('/course/:courseId', protect, checkCourseAccess(fromParam('courseId')), async (req, res) => {
  try {
    const mongoose = require('mongoose');
    const courseId = req.params.courseId;
    
    // Validate course ID
    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid course ID'
      });
    }
    
    // Find all modules for the course
    const modules = await Module.find({
      course: courseId,
      ...studentModuleQuery(treatAsStudent(req)),
    }).select('_id');
    const moduleIds = modules.map(m => m._id);
    // Find all pages for those modules
    const pages = await Page.find({ module: { $in: moduleIds } });
    res.json({ success: true, data: pages });
  } catch (err) {
    console.error('Error fetching pages for course:', err);
    res.status(500).json({ success: false, message: 'Error fetching pages for course' });
  }
});

// Get all pages for a group set
router.get('/groupset/:groupSetId', protect, getPagesByGroupSet);

module.exports = router; 