const { permissionRole } = require('../utils/roles');
const Page = require('../models/page.model');
const Module = require('../models/module.model');
const { validationResult } = require('express-validator');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const Course = require('../models/course.model');
const fileAssetService = require('../services/fileAsset.service');
const { assertCourseFilesMutable } = require('../services/fileLifecycle.service');
const { paths, isPathInside } = require('../config/paths');
const { enforceCourseAccess } = require('../services/courseAccess.service');

/** Course that owns a page (via its module, or its group set). */
async function resolveCourseForPage(page) {
  const fields = 'instructor teachingAssistants students rootAccountId';
  if (page.module) {
    const mod = await Module.findById(page.module).select('course').lean();
    if (mod?.course) return Course.findById(mod.course).select(fields).lean();
  }
  if (page.groupSet) {
    const GroupSet = require('../models/GroupSet');
    const gs = await GroupSet.findById(page.groupSet).select('course').lean();
    if (gs?.course) return Course.findById(gs.course).select(fields).lean();
  }
  return null;
}

// @desc    Create a page under a module
// @route   POST /api/pages
// @access  Private (Teacher/Admin)
exports.createPage = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(err => ({
          field: err.param,
          message: err.msg
        }))
      });
    }
    const { title, module, groupSet, content } = req.body;
    
    // Validate module ID if provided
    if (module && !mongoose.Types.ObjectId.isValid(module)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid module ID'
      });
    }

    // If module is provided, verify it exists and user has access
    if (module) {
      const moduleDoc = await Module.findById(module).populate('course');
      if (!moduleDoc) {
        return res.status(404).json({
          success: false,
          message: 'Module not found'
        });
      }
      // Check if user is authorized (instructor or admin)
      const course = moduleDoc.course;
      const instructorId = course?.instructor?.toString?.();
      const requestUserId = req.user?._id?.toString?.() || req.user?.id;

      // Treat missing instructor linkage as unauthorized instead of throwing.
      if (permissionRole(req.user) !== 'admin' && (!instructorId || instructorId !== requestUserId)) {
        return res.status(403).json({
          success: false,
          message: 'Not authorized to create pages in this module'
        });
      }
    }
    
    let course = null;
    if (module) {
      const moduleDoc = await Module.findById(module).populate('course');
      course = moduleDoc?.course;
    }
    if (course) await assertCourseFilesMutable(course, req.user, { action: 'page_attachment_upload' });
    const { fileAssetIds, attachments } = await fileAssetService.resolveAttachmentsFromRequest(req, {
      user: req.user,
      courseId: course?._id,
      category: 'page',
    });
    const pageData = { title, content, attachments, fileAssets: fileAssetIds };
    if (module) pageData.module = module;
    if (groupSet) pageData.groupSet = groupSet;
    const page = await Page.create(pageData);
    // Add page to module if module is present
    if (module) {
      await Module.findByIdAndUpdate(module, { $push: { pages: page._id } });
    }
    res.status(201).json({ success: true, data: page });
  } catch (err) {
    console.error('Create page error:', err);
    res.status(500).json({ success: false, message: 'Server error during page creation', error: err.message });
  }
};

// @desc    Get all pages in a module
// @route   GET /api/pages/:moduleId
// @access  Private
exports.getPagesByModule = async (req, res) => {
  try {
    const moduleId = req.params.moduleId;


    // Validate moduleId
    if (!moduleId || !mongoose.Types.ObjectId.isValid(moduleId)) {
      console.error('Invalid module ID:', moduleId);
      return res.status(400).json({
        success: false,
        message: 'Invalid module ID'
      });
    }

    // Check if module exists
    const module = await Module.findById(moduleId);
    if (!module) {
      console.error('Module not found:', moduleId);
      return res.status(404).json({
        success: false,
        message: 'Module not found'
      });
    }

    const {
      treatAsStudent,
      studentPageListQuery,
    } = require('../services/studentView/visibility.service');
    const isStudent = treatAsStudent(req);
    let pages;
    if (isStudent) {
      if (!module.published) {
        pages = [];
      } else {
        pages = await Page.find({ module: moduleId, ...studentPageListQuery(true) });
      }
    } else {
      // Teacher/admin: return all pages
      pages = await Page.find({ module: moduleId });
    }

    
    res.json({
      success: true,
      data: pages
    });
  } catch (err) {
    console.error('Get pages error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching pages',
      error: err.message
    });
  }
};

// @desc    View a single page
// @route   GET /api/pages/view/:id
// @access  Private
exports.getPageById = async (req, res) => {
  try {
    const pageId = req.params.id;
    // Validate pageId
    if (!pageId || !mongoose.Types.ObjectId.isValid(pageId)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid page ID' 
      });
    }
    const page = await Page.findById(pageId);
    if (!page) {
      return res.status(404).json({ success: false, message: 'Page not found' });
    }
    const pageCourse = await resolveCourseForPage(page);
    if (pageCourse && enforceCourseAccess(req, res, pageCourse, 'member', 'page.getPageById')) return;

    const {
      treatAsStudent,
      assertStudentPageReadable,
    } = require('../services/studentView/visibility.service');
    const isStudent = treatAsStudent(req);
    if (isStudent && page.module) {
      const Module = require('../models/module.model');
      const parentModule = await Module.findById(page.module).select('published').lean();
      const readable = assertStudentPageReadable(isStudent, page, parentModule);
      if (!readable.ok) {
        return res.status(readable.status).json({
          success: false,
          message: readable.message,
        });
      }
    } else if (isStudent) {
      const readable = assertStudentPageReadable(isStudent, page, null);
      if (!readable.ok) {
        return res.status(readable.status).json({
          success: false,
          message: readable.message,
        });
      }
    }

    res.json({ success: true, data: page });
  } catch (err) {
    console.error('Get page error:', err);
    res.status(500).json({ success: false, message: 'Server error while fetching page', error: err.message });
  }
};

// @desc    Update a page
// @route   PUT /api/pages/:id
// @access  Private (Teacher/Admin)
exports.updatePage = async (req, res) => {
  try {
    const { title, content } = req.body;
    
    // Validate if the ID is a valid MongoDB ObjectId
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid page ID format'
      });
    }

    // Validate title if provided (not undefined)
    if (title !== undefined) {
      if (!title || !title.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Title cannot be empty'
        });
      }
    }

    // Validate content if provided (not undefined)
    if (content !== undefined) {
      if (!content || (typeof content === 'string' && !content.trim())) {
        return res.status(400).json({
          success: false,
          message: 'Content cannot be empty'
        });
      }
    }

    const page = await Page.findById(req.params.id);
    if (!page) {
      return res.status(404).json({
        success: false,
        message: 'Page not found'
      });
    }

    // Get the module to check authorization
    const module = await Module.findById(page.module);
    if (!module) {
      return res.status(404).json({
        success: false,
        message: 'Module not found'
      });
    }

    // Get the course to check authorization
    const course = await Course.findById(module.course);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: 'Course not found'
      });
    }

    // Check if user is authorized to update
    if (permissionRole(req.user) !== 'admin' && course.instructor.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to update this page'
      });
    }
    if (enforceCourseAccess(req, res, course, 'staff', 'page.updatePage', { write: true })) return;

    if (req.files?.length || fileAssetService.parseFileAssetIdsFromBody(req.body).length) {
      await assertCourseFilesMutable(course, req.user, { action: 'page_attachment_update' });
      const resolved = await fileAssetService.resolveAttachmentsFromRequest(req, {
        user: req.user,
        courseId: course._id,
        category: 'page',
      });
      let removeIds = req.body.removeFileAssetIds;
      if (typeof removeIds === 'string') {
        try {
          removeIds = JSON.parse(removeIds);
        } catch {
          removeIds = [];
        }
      }
      if (Array.isArray(removeIds) && removeIds.length) {
        for (const id of removeIds) {
          await fileAssetService.deleteFileAsset(id, req.user, { ip: req.ip }).catch(() => {});
        }
        const removeSet = new Set(removeIds.map(String));
        page.fileAssets = (page.fileAssets || []).filter((id) => !removeSet.has(String(id)));
      }
      const mergedIds = [...new Set([...(page.fileAssets || []).map(String), ...resolved.fileAssetIds.map(String)])];
      page.fileAssets = mergedIds;
      page.attachments = mergedIds.map((id) => fileAssetService.buildDownloadPath(id));
      await fileAssetService.attachFileAssets(resolved.fileAssetIds, {
        courseId: course._id,
        pageId: page._id,
        category: 'page',
      });
    }

    // Update the page (only update provided fields)
    if (title !== undefined) page.title = title.trim();
    if (content !== undefined) page.content = content;
    await page.save();

    res.json({
      success: true,
      data: page
    });
  } catch (err) {
    console.error('Update page error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while updating page',
      error: err.message
    });
  }
};

// @desc    Get all pages in a group set
// @route   GET /api/pages/groupset/:groupSetId
// @access  Private
exports.getPagesByGroupSet = async (req, res) => {
  try {
    const groupSetId = req.params.groupSetId;
    if (!groupSetId || !mongoose.Types.ObjectId.isValid(groupSetId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid groupSet ID'
      });
    }
    const pages = await Page.find({ groupSet: groupSetId });
    res.json({ success: true, data: pages });
  } catch (err) {
    console.error('Get pages by groupSet error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching pages by groupSet',
      error: err.message
    });
  }
};

// @desc    Delete a page
// @route   DELETE /api/pages/:id
// @access  Private (Teacher/Admin)
exports.deletePage = async (req, res) => {
  try {
    const pageId = req.params.id;
    
    // Validate if the ID is a valid MongoDB ObjectId
    if (!mongoose.Types.ObjectId.isValid(pageId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid page ID format'
      });
    }

    const page = await Page.findById(pageId);
    if (!page) {
      return res.status(404).json({
        success: false,
        message: 'Page not found'
      });
    }

    // Get the module to check authorization
    const module = await Module.findById(page.module);
    if (!module) {
      return res.status(404).json({
        success: false,
        message: 'Module not found'
      });
    }

    // Get the course to check authorization
    const course = await Course.findById(module.course);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: 'Course not found'
      });
    }

    // Check if user is authorized to delete
    if (permissionRole(req.user) !== 'admin' && course.instructor.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to delete this page'
      });
    }
    if (enforceCourseAccess(req, res, course, 'staff', 'page.deletePage', { write: true })) return;

    // Delete attachments
    if (page.attachments && page.attachments.length > 0) {
      for (const attachment of page.attachments) {
        const filePath = path.resolve(path.join(__dirname, '..', attachment)); // nosemgrep: javascript.express.security.audit.express-path-join-resolve-traversal.express-path-join-resolve-traversal
        if (!isPathInside(paths.uploads, filePath)) {
          continue;
        }
        try {
          await fs.unlink(filePath);
        } catch (err) {
          console.error('Error deleting attachment:', err);
        }
      }
    }

    // Remove page from module
    if (module) {
      await Module.findByIdAndUpdate(module._id, { $pull: { pages: pageId } });
    }

    // Delete the page
    await Page.findByIdAndDelete(pageId);

    res.json({
      success: true,
      message: 'Page deleted successfully'
    });
  } catch (err) {
    console.error('Delete page error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting page',
      error: err.message
    });
  }
}; 