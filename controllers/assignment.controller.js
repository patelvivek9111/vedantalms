const { permissionRole } = require('../utils/roles');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Module = require('../models/module.model');
const GroupSet = require('../models/GroupSet');
const gradingPeriodAssignmentService = require('../services/gradingPeriodAssignment.service');
const fs = require('fs').promises;
const path = require('path');
const mongoose = require('mongoose');
const { startOfWeek, endOfDay, addDays } = require('date-fns');
const fileAssetService = require('../services/fileAsset.service');
const { resolveCourseForAssignment, assertCourseFilesMutable } = require('../services/fileLifecycle.service');
const assignmentAccess = require('../services/assignmentAccess.service');
const timedQuizAttemptService = require('../services/timedQuizAttempt.service');
const { allowAnswerKey } = require('../utils/answerKey');
const assignmentGroupService = require('../services/assignmentGroup.service');
const todoQueryService = require('../services/planner/todoQuery.service');
const {
  notifyAssignmentCreated,
  notifyAssignmentUpdated,
  notifyAssignmentPublished,
} = require('../services/notification/academicNotificationProducers.service');
const rubricService = require('../services/rubric.service');
const {
  applyStudentAnnotationFields,
} = require('../services/docviewer/studentAnnotation.service');
const {
  normalizePeerReviewFields,
  applyPeerReviewFields,
} = require('../services/peerReview/peerReviewConfig.service');
const {
  parseQuizSubmissionMode,
  isPaperUploadQuiz,
  applyPaperUploadQuizFields,
  validatePaperUploadQuizPayload,
} = require('../utils/quizSubmissionMode');
const { readMapField, hasMapFieldValue } = require('../utils/mongooseSerialize');
const { questionProblem, clearOnlineOnlyOptions } = require('../utils/assignmentQuestions');
const { evaluateCourseAccess } = require('../services/courseAccess.service');

function parseOptionalDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d : null;
}

function parseBooleanFlag(value, defaultValue) {
  if (value === undefined) return defaultValue;
  return value === 'true' || value === true;
}

/** Canvas schedule: availableFrom <= dueDate; lockAt (if set) >= dueDate. */
function validateAssignmentSchedule({ availableFrom, dueDate, lockAt }) {
  const from = availableFrom ? new Date(availableFrom) : null;
  const due = dueDate ? new Date(dueDate) : null;
  const until = lockAt ? new Date(lockAt) : null;

  if (from && due && Number.isFinite(from.getTime()) && Number.isFinite(due.getTime()) && from >= due) {
    const err = new Error('Available from must be before the due date');
    err.statusCode = 400;
    err.code = 'INVALID_ASSIGNMENT_SCHEDULE';
    throw err;
  }
  if (until && due && Number.isFinite(until.getTime()) && Number.isFinite(due.getTime()) && until < due) {
    const err = new Error('Available until / lock at must be on or after the due date');
    err.statusCode = 400;
    err.code = 'INVALID_ASSIGNMENT_LOCK_AT';
    throw err;
  }
}

/** Plain object or Mongoose doc → assignment JSON with computed totalPoints (matches getModuleAssignments). */
const enrichAssignmentTotalPoints = (a) => {
  const obj = typeof a.toObject === 'function' ? a.toObject() : { ...a };
  let totalPoints = 0;
  if (obj.isOfflineAssignment && obj.totalPoints) {
    totalPoints = obj.totalPoints;
  } else if (isPaperUploadQuiz(obj) && obj.totalPoints) {
    totalPoints = obj.totalPoints;
  } else if (Array.isArray(obj.questions) && obj.questions.length > 0) {
    totalPoints = obj.questions.reduce((sum, q) => sum + (q.points || 0), 0);
  } else if (obj.totalPoints) {
    totalPoints = obj.totalPoints;
  }
  obj.totalPoints = totalPoints;
  return obj;
};

// Create a new assignment
exports.createAssignment = async (req, res) => {
  try {
    const { title, description, moduleId, availableFrom, dueDate, questions, group } = req.body;
    
    // Group assignments may come with a group set and no module.
    const home = moduleId
      ? await Module.findById(moduleId).select('course').lean()
      : mongoose.isValidObjectId(req.body.groupSet)
        ? await GroupSet.findById(req.body.groupSet).select('course').lean()
        : null;
    const course = home?.course ? await require('../models/course.model').findById(home.course) : null;
    if (course) await assertCourseFilesMutable(course, req.user, { action: 'assignment_attachment_upload' });
    const { fileAssetIds, attachments } = await fileAssetService.resolveAttachmentsFromRequest(req, {
      user: req.user,
      courseId: course?._id,
      category: 'assignment',
    });

    const parsedQuestions = questions ? JSON.parse(questions) : [];
    const isGradedQuiz = req.body.isGradedQuiz === 'true' || req.body.isGradedQuiz === true;
    const quizSubmissionMode = parseQuizSubmissionMode(req.body.quizSubmissionMode, isGradedQuiz);
    const gradeReleaseMode =
      req.body.gradeReleaseMode || (isGradedQuiz ? 'manual' : 'immediate');
    const totalPoints = req.body.totalPoints ? parseFloat(req.body.totalPoints) : 0;

    if (quizSubmissionMode === 'paper_upload') {
      const validationErrors = validatePaperUploadQuizPayload({
        isGradedQuiz,
        totalPoints,
      });
      if (validationErrors.length) {
        return res.status(400).json({ message: validationErrors[0] });
      }
    }

    const problem = questionProblem(parsedQuestions, {
      isGradedQuiz,
      quizSubmissionMode,
      isOfflineAssignment: parseBooleanFlag(req.body.isOfflineAssignment, false),
    });
    if (problem) return res.status(400).json({ message: problem });

    const lockAt = parseOptionalDate(req.body.lockAt);
    validateAssignmentSchedule({ availableFrom, dueDate, lockAt });

    // Build assignment data object
    const assignmentData = {
      title,
      description,
      availableFrom,
      dueDate,
      lockAt,
      lockAfterDue: parseBooleanFlag(req.body.lockAfterDue, true),
      locked: false,
      attachments,
      fileAssets: fileAssetIds,
      createdBy: req.user._id,
      questions: quizSubmissionMode === 'paper_upload' ? [] : parsedQuestions,
      isGroupAssignment: req.body.isGroupAssignment === 'true' || req.body.isGroupAssignment === true,
      groupSet: req.body.groupSet || null,
      group,
      groupId: req.body.groupId || null,
      isGradedQuiz,
      quizSubmissionMode,
      isTimedQuiz: req.body.isTimedQuiz === 'true' || req.body.isTimedQuiz === true,
      quizTimeLimit: req.body.quizTimeLimit ? parseInt(req.body.quizTimeLimit) : null,
      allowStudentUploads: req.body.allowStudentUploads === 'true' || req.body.allowStudentUploads === true,
      displayMode: req.body.displayMode || 'single',
      showCorrectAnswers: req.body.showCorrectAnswers === 'true' || req.body.showCorrectAnswers === true,
      showStudentAnswers: req.body.showStudentAnswers === 'true' || req.body.showStudentAnswers === true,
      gradeReleaseMode,
      defaultGradeHidden:
        req.body.defaultGradeHidden !== undefined
          ? req.body.defaultGradeHidden === 'true' || req.body.defaultGradeHidden === true
          : gradeReleaseMode === 'manual',
      isOfflineAssignment: req.body.isOfflineAssignment === 'true' || req.body.isOfflineAssignment === true,
      totalPoints,
    };

    try {
      await applyStudentAnnotationFields(req.body, assignmentData);
    } catch (annErr) {
      return res.status(annErr.statusCode || 400).json({ message: annErr.message });
    }

    const peerFields = normalizePeerReviewFields(req.body);
    if (peerFields) applyPeerReviewFields(assignmentData, peerFields);
    clearOnlineOnlyOptions(assignmentData);

    const explicitPeriodId =
      req.body.gradingPeriodId !== undefined && req.body.gradingPeriodId
        ? req.body.gradingPeriodId
        : null;
    if (explicitPeriodId) {
      assignmentData.gradingPeriodId = explicitPeriodId;
    } else {
      assignmentData.gradingPeriodId = course?._id
        ? await gradingPeriodAssignmentService.resolvePeriodIdForCourseDueDate(course._id, dueDate)
        : null;
    }

    if (quizSubmissionMode === 'paper_upload') {
      applyPaperUploadQuizFields(assignmentData);
    }
    // Only set module for non-group assignments
    if (moduleId && !assignmentData.isGroupAssignment) {
      assignmentData.module = moduleId;
    }

    const assignment = new Assignment(assignmentData);
    if (course) {
      assignmentGroupService.applyAssignmentGroupSelection(assignment, course, {
        group,
        groupId: req.body.groupId,
      });
    }

    try {
      const resolvedRubric = await rubricService.resolveAssignmentRubricFields(req.body, {
        user: req.user,
        req,
        courseId: course?._id,
      });
      if (resolvedRubric) {
        rubricService.applyRubricToAssignment(assignment, resolvedRubric);
      }
    } catch (rubricErr) {
      return res.status(rubricErr.status || 400).json({ message: rubricErr.message });
    }

    await assignment.save();
    if (assignment.published) {
      notifyAssignmentCreated({
        assignment,
        course,
        actor: req.user,
        requestId: req.id,
      }).catch((err) => console.error('assignment.created notification error:', err));
    }
    res.status(201).json(assignment);
  } catch (error) {
    // If there's an error, delete any uploaded files
    if (req.files) {
      await Promise.all(req.files.map(file => 
        fs.unlink(file.path).catch(err => console.error('Error deleting file:', err))
      ));
    }
    res.status(error.statusCode || 500).json({ message: error.message, code: error.code });
  }
};

// Get all assignments for a module
exports.getModuleAssignments = async (req, res) => {
  try {
    const {
      treatAsStudent,
      studentAssignmentListQuery,
    } = require('../services/studentView/visibility.service');
    const isStudent = treatAsStudent(req);
    if (isStudent) {
      const moduleDoc = await Module.findById(req.params.moduleId).select('published').lean();
      if (!moduleDoc || moduleDoc.published === false) {
        return res.json([]);
      }
    }
    const now = new Date();
    const assignments = await Assignment.find({
      module: req.params.moduleId,
      ...studentAssignmentListQuery(isStudent, now),
    })
      .populate('createdBy', 'firstName lastName profilePicture')
      .sort({ createdAt: -1 });
    res.json(assignments.map(enrichAssignmentTotalPoints));
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

/**
 * One request for all module-linked assignments in a course (replaces N× GET /module/:id).
 * Response: { success, byModuleId: { [moduleId]: Assignment[] } } — same shape per module as getModuleAssignments.
 */
exports.getCourseModuleAssignmentsBulk = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ message: 'Invalid course ID' });
    }
    const {
      treatAsStudent,
      studentModuleQuery,
      studentAssignmentListQuery,
    } = require('../services/studentView/visibility.service');
    const isStudent = treatAsStudent(req);
    const modules = await Module.find({
      course: courseId,
      ...studentModuleQuery(isStudent),
    }).select('_id').lean();
    const moduleIds = modules.map((m) => m._id);
    const byModuleId = {};
    moduleIds.forEach((id) => {
      byModuleId[id.toString()] = [];
    });
    if (moduleIds.length === 0) {
      return res.json({ success: true, byModuleId });
    }
    const now = new Date();
    const query = {
      module: { $in: moduleIds },
      ...studentAssignmentListQuery(isStudent, now),
    };
    const assignments = await Assignment.find(query)
      .populate('createdBy', 'firstName lastName profilePicture')
      .sort({ createdAt: -1 })
      .lean();
    const withPoints = assignments.map(enrichAssignmentTotalPoints);
    for (const a of withPoints) {
      const mid = (a.module && a.module.toString) ? a.module.toString() : String(a.module || '');
      if (mid && Object.prototype.hasOwnProperty.call(byModuleId, mid)) {
        byModuleId[mid].push(a);
      } else if (mid) {
        byModuleId[mid] = [a];
      }
    }
    res.json({ success: true, byModuleId });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

// Get a single assignment
exports.getAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id)
      .populate('createdBy', 'firstName lastName profilePicture')
      // The course id saves the page from asking for the module as well.
      .populate('module', 'title course')
      .populate({
        path: 'groupSet',
        select: 'name course',
        populate: { path: 'course', select: '_id title' },
      });
      
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }
    const access = await assignmentAccess.assertStudentCanViewAssignment(req.user, assignment, {
      preview: req.query.preview === 'true',
    });
    const payload = assignment.toObject();
    if (access.previewMetadata) {
      payload.access = access.previewMetadata;
    }
    payload.attachments = fileAssetService.enrichLegacyFileUrls(payload.attachments, req.user._id);
    const FileAsset = require('../models/fileAsset.model');
    const idsFromAssets = (payload.fileAssets || []).map((id) => String(id));
    const idsFromUrls = (payload.attachments || [])
      .filter((url) => typeof url === 'string')
      .map((url) => {
        const match = url.match(/\/api\/files\/([a-f0-9]{24})\//i);
        return match ? match[1] : null;
      })
      .filter(Boolean);
    const ids = [...new Set([...idsFromAssets, ...idsFromUrls])];
    if (ids.length) {
      const assets = await FileAsset.find({ _id: { $in: ids }, isDeleted: { $ne: true } }).lean();
      const byId = new Map(assets.map((a) => [String(a._id), a]));
      payload.attachmentFiles = ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((a) => fileAssetService.serializeFileAsset(a, req.user._id));
    } else {
      payload.attachmentFiles = [];
    }
    if (payload.questions?.length && (await timedQuizAttemptService.hasHandedIn(req.user, assignment))) {
      allowAnswerKey(res, assignment._id);
    }
    res.json(payload);
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

// Lightweight metadata for dashboard widgets (e.g. To Do assessment updates)
exports.getAssignmentMetadataBulk = async (req, res) => {
  try {
    const rawIds = req.query.ids;
    const ids = (Array.isArray(rawIds) ? rawIds : String(rawIds || '').split(','))
      .map((id) => String(id).trim())
      .filter(Boolean)
      .slice(0, 50);

    const data = {};
    for (const id of ids) {
      data[id] = { totalPoints: null };
    }
    if (!ids.length) {
      return res.json({ success: true, data });
    }

    const assignments = await Assignment.find({ _id: { $in: ids } })
      .select(
        'totalPoints title published module groupSet isGroupAssignment availableFrom lockAt lockAfterDue dueDate locked'
      )
      .lean();

    const moduleIds = [
      ...new Set(assignments.map((a) => (a.module ? String(a.module) : null)).filter(Boolean)),
    ];
    const groupSetIds = [
      ...new Set(assignments.map((a) => (a.groupSet ? String(a.groupSet) : null)).filter(Boolean)),
    ];

    const [modules, groupSets] = await Promise.all([
      moduleIds.length
        ? Module.find({ _id: { $in: moduleIds } }).populate('course').lean()
        : [],
      groupSetIds.length
        ? GroupSet.find({ _id: { $in: groupSetIds } }).populate('course').lean()
        : [],
    ]);
    const moduleById = new Map(modules.map((m) => [String(m._id), m]));
    const groupSetById = new Map(groupSets.map((g) => [String(g._id), g]));

    await Promise.all(
      assignments.map(async (assignment) => {
        const id = String(assignment._id);
        try {
          const moduleDoc = assignment.module ? moduleById.get(String(assignment.module)) : null;
          const groupSet = assignment.groupSet
            ? groupSetById.get(String(assignment.groupSet))
            : null;
          const course = moduleDoc?.course || groupSet?.course || null;
          if (!course) {
            return;
          }
          await assignmentAccess.assertStudentCanViewAssignment(req.user, assignment, {
            context: { assignment, module: moduleDoc, groupSet, course },
          });
          data[id] = {
            totalPoints: typeof assignment.totalPoints === 'number' ? assignment.totalPoints : null,
            title: assignment.title || null,
          };
        } catch {
          data[id] = { totalPoints: null };
        }
      })
    );

    res.json({ success: true, data });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
      code: error.code,
    });
  }
};

// Update an assignment
exports.updateAssignment = async (req, res) => {
  try {
    const { title, description, availableFrom, dueDate, questions, group } = req.body;
    
    const assignment = await Assignment.findById(req.params.id);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }
    
    // The route already checked for course staff. Work that belongs to no course stays with its creator.
    const course = await resolveCourseForAssignment(assignment._id);
    if (!course && String(assignment.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to update this assignment' });
    }

    // Check if there are existing submissions
    const submissionCount = await Submission.countDocuments({ assignment: req.params.id });
    const hasSubmissions = submissionCount > 0;
    
    let removeIds = req.body.removeFileAssetIds;
    if (typeof removeIds === 'string') {
      try {
        removeIds = JSON.parse(removeIds);
      } catch {
        removeIds = [];
      }
    }
    const removeSet = new Set((Array.isArray(removeIds) ? removeIds : []).map(String));

    if (removeSet.size) {
      await assertCourseFilesMutable(course, req.user, { action: 'assignment_attachment_remove' });
      for (const id of removeSet) {
        await fileAssetService.deleteFileAsset(id, req.user, { ip: req.ip }).catch(() => {});
      }
      assignment.fileAssets = (assignment.fileAssets || []).filter((id) => !removeSet.has(String(id)));
    }

    let incomingFileIds = fileAssetService.parseFileAssetIdsFromBody(req.body).filter(
      (id) => !removeSet.has(String(id))
    );

    if (req.files?.length || incomingFileIds.length) {
      await assertCourseFilesMutable(course, req.user, { action: 'assignment_attachment_update' });
      const resolved = await fileAssetService.resolveAttachmentsFromRequest(
        {
          ...req,
          body: { ...req.body, fileAssetIds: JSON.stringify(incomingFileIds) },
        },
        {
          user: req.user,
          courseId: course?._id,
          assignmentId: assignment._id,
          category: 'assignment',
        }
      );
      const mergedIds = [...new Set([...(assignment.fileAssets || []).map(String), ...resolved.fileAssetIds.map(String)])];
      assignment.fileAssets = mergedIds;
      assignment.attachments = mergedIds.map((id) => fileAssetService.buildDownloadPathForUser(id, req.user._id));
      await fileAssetService.attachFileAssets(resolved.fileAssetIds, {
        courseId: course?._id,
        assignmentId: assignment._id,
        category: 'assignment',
      });
    }

    // Update the assignment
    assignment.title = title || assignment.title;
    assignment.description = description || assignment.description;
    assignment.availableFrom = availableFrom || assignment.availableFrom;
    assignment.dueDate = dueDate || assignment.dueDate;
    if (req.body.lockAfterDue !== undefined) {
      assignment.lockAfterDue = parseBooleanFlag(req.body.lockAfterDue, assignment.lockAfterDue !== false);
    }
    if (req.body.lockAt !== undefined) {
      assignment.lockAt = parseOptionalDate(req.body.lockAt);
    }
    validateAssignmentSchedule({
      availableFrom: assignment.availableFrom,
      dueDate: assignment.dueDate,
      lockAt: assignment.lockAt,
    });
    if (group !== undefined || req.body.groupId !== undefined) {
      assignmentGroupService.applyAssignmentGroupSelection(assignment, course, {
        group,
        groupId: req.body.groupId,
      });
    }
    if (req.body.isGradedQuiz !== undefined) assignment.isGradedQuiz = req.body.isGradedQuiz === 'true' || req.body.isGradedQuiz === true;
    if (req.body.quizSubmissionMode !== undefined || req.body.isGradedQuiz !== undefined) {
      assignment.quizSubmissionMode = parseQuizSubmissionMode(
        req.body.quizSubmissionMode ?? assignment.quizSubmissionMode,
        assignment.isGradedQuiz
      );
    }
    if (req.body.isTimedQuiz !== undefined) assignment.isTimedQuiz = req.body.isTimedQuiz === 'true' || req.body.isTimedQuiz === true;
    if (req.body.quizTimeLimit !== undefined) assignment.quizTimeLimit = req.body.quizTimeLimit ? parseInt(req.body.quizTimeLimit) : null;
    if (req.body.allowStudentUploads !== undefined) assignment.allowStudentUploads = req.body.allowStudentUploads === 'true' || req.body.allowStudentUploads === true;
    try {
      const patch = {
        fileAssets: assignment.fileAssets,
      };
      await applyStudentAnnotationFields(req.body, patch, { existing: assignment });
      if (req.body.isStudentAnnotation !== undefined || req.body.annotatableAttachmentId !== undefined) {
        assignment.isStudentAnnotation = patch.isStudentAnnotation;
        assignment.annotatableAttachmentId = patch.annotatableAttachmentId;
        if (patch.isStudentAnnotation) {
          assignment.allowStudentUploads = false;
          assignment.isGradedQuiz = false;
          assignment.isOfflineAssignment = false;
          if (patch.fileAssets) assignment.fileAssets = patch.fileAssets;
        }
      }
    } catch (annErr) {
      return res.status(annErr.statusCode || 400).json({ message: annErr.message });
    }
    if (req.body.displayMode !== undefined) assignment.displayMode = req.body.displayMode;
    if (req.body.showCorrectAnswers !== undefined) assignment.showCorrectAnswers = req.body.showCorrectAnswers === 'true' || req.body.showCorrectAnswers === true;
    if (req.body.showStudentAnswers !== undefined) assignment.showStudentAnswers = req.body.showStudentAnswers === 'true' || req.body.showStudentAnswers === true;
    if (req.body.gradeReleaseMode !== undefined) assignment.gradeReleaseMode = req.body.gradeReleaseMode;
    if (req.body.defaultGradeHidden !== undefined) assignment.defaultGradeHidden = req.body.defaultGradeHidden === 'true' || req.body.defaultGradeHidden === true;
    if (req.body.isOfflineAssignment !== undefined) assignment.isOfflineAssignment = req.body.isOfflineAssignment === 'true' || req.body.isOfflineAssignment === true;
    if (
      req.body.peerReviews !== undefined ||
      req.body.peer_reviews !== undefined ||
      req.body.automaticPeerReviews !== undefined ||
      req.body.peerReviewCount !== undefined ||
      req.body.anonymousPeerReviews !== undefined ||
      req.body.intraGroupPeerReviews !== undefined ||
      req.body.peerReviewsAssignAt !== undefined
    ) {
      const peerFields = normalizePeerReviewFields(req.body, assignment);
      if (peerFields) applyPeerReviewFields(assignment, peerFields);
    }
    if (req.body.totalPoints !== undefined) assignment.totalPoints = req.body.totalPoints ? parseFloat(req.body.totalPoints) : 0;
    if (req.body.gradingPeriodId !== undefined && req.body.gradingPeriodId) {
      assignment.gradingPeriodId = req.body.gradingPeriodId;
    } else if (dueDate !== undefined && course?._id) {
      // Due date changed without an explicit period → re-slot automatically.
      assignment.gradingPeriodId =
        await gradingPeriodAssignmentService.resolvePeriodIdForCourseDueDate(
          course._id,
          assignment.dueDate
        );
    }
    
    // Update questions if provided
    if (questions) {
      try {
        const parsedQuestions = JSON.parse(questions);
        // Validate questions structure
        if (Array.isArray(parsedQuestions)) {
          // If there are submissions, check for critical changes
          if (hasSubmissions) {
            const oldQuestions = assignment.questions || [];
            const newQuestions = parsedQuestions;
            
            // Check if questions were added or removed
            if (newQuestions.length !== oldQuestions.length) {
              return res.status(400).json({ 
                message: 'Cannot add or remove questions after students have submitted. You can only modify question text, options, or points.',
                submissionCount: submissionCount
              });
            }
            
            // Check if question types were changed
            for (let i = 0; i < newQuestions.length; i++) {
              if (oldQuestions[i] && oldQuestions[i].type !== newQuestions[i].type) {
                return res.status(400).json({ 
                  message: 'Cannot change question types after students have submitted. You can only modify question text, options, or points.',
                  submissionCount: submissionCount
                });
              }
            }
          }
          
          assignment.questions = parsedQuestions.map((q) => ({
            id: q.id || new mongoose.Types.ObjectId().toString(),
            type: q.type,
            text: q.text || '',
            points: q.points ?? 0,
            options:
              q.type === 'multiple-choice' && Array.isArray(q.options)
                ? q.options.map((opt) => ({
                    text: opt.text || '',
                    isCorrect: Boolean(opt.isCorrect),
                  }))
                : undefined,
            leftItems:
              q.type === 'matching' && Array.isArray(q.leftItems)
                ? q.leftItems.map((item) => ({
                    id: item.id || new mongoose.Types.ObjectId().toString(),
                    text: item.text || '',
                  }))
                : undefined,
            rightItems:
              q.type === 'matching' && Array.isArray(q.rightItems)
                ? q.rightItems.map((item) => ({
                    id: item.id || new mongoose.Types.ObjectId().toString(),
                    text: item.text || '',
                  }))
                : undefined,
          }));
        }
      } catch (err) {
        console.error('Error parsing questions:', err);
        return res.status(400).json({ message: 'Invalid questions format' });
      }
    }

    if (questions) {
      const problem = questionProblem(assignment.questions, assignment);
      if (problem) return res.status(400).json({ message: problem });
    }
    clearOnlineOnlyOptions(assignment);

    if (assignment.quizSubmissionMode === 'paper_upload') {
      const validationErrors = validatePaperUploadQuizPayload({
        isGradedQuiz: assignment.isGradedQuiz,
        totalPoints: assignment.totalPoints,
      });
      if (validationErrors.length) {
        return res.status(400).json({ message: validationErrors[0] });
      }
      applyPaperUploadQuizFields(assignment);
      if (!hasSubmissions) {
        assignment.questions = [];
      }
    }

    try {
      const resolvedRubric = await rubricService.resolveAssignmentRubricFields(req.body, {
        user: req.user,
        req,
        courseId: course?._id,
      });
      if (resolvedRubric) {
        rubricService.applyRubricToAssignment(assignment, resolvedRubric);
      }
    } catch (rubricErr) {
      return res.status(rubricErr.status || 400).json({ message: rubricErr.message });
    }

    await assignment.save();
    if (assignment.published) {
      notifyAssignmentUpdated({
        assignment,
        course,
        actor: req.user,
        requestId: req.id,
      }).catch((err) => console.error('assignment.updated notification error:', err));
    }
    res.json({
      success: true,
      data: assignment,
      submissionCount: submissionCount,
      hasSubmissions: hasSubmissions
    });
  } catch (error) {
    if (req.files?.length) {
      await Promise.all(
        req.files.map((file) =>
          fs.unlink(file.path).catch((err) => console.error('Error deleting file:', err))
        )
      );
    }
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    if (status >= 500) {
      console.error('updateAssignment error:', error);
    }
    res.status(status).json({
      success: false,
      message: error.message || 'Failed to update assignment',
      submissionCount: error.submissionCount,
    });
  }
};

// Delete an assignment
exports.deleteAssignment = async (req, res) => {
  try {

    const assignment = await Assignment.findById(req.params.id);
    if (!assignment) {
      console.error('[DeleteAssignment] Assignment not found:', req.params.id);
      return res.status(404).json({ message: 'Assignment not found' });
    }
    // The route already checked for course staff. Work that belongs to no course stays with its creator.
    const course = await resolveCourseForAssignment(assignment._id);
    if (!course && String(assignment.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this assignment' });
    }
    // Delete all files
    if (Array.isArray(assignment.attachments) && assignment.attachments.length > 0) {
      await Promise.all(assignment.attachments.map(async (attachment) => {
        const filePath = path.join(__dirname, '..', attachment);
        try {
          await fs.unlink(filePath);

        } catch (err) {
          console.error('[DeleteAssignment] Error deleting file:', filePath, err.message);
        }
      }));
    } else {
      
    }
    // Delete all submissions for this assignment
    try {
      const result = await Submission.deleteMany({ assignment: req.params.id });

    } catch (err) {
      console.error('[DeleteAssignment] Error deleting submissions:', err.message);
    }
    try {
      await assignment.deleteOne();

      res.json({ message: 'Assignment deleted successfully' });
    } catch (removeError) {
      console.error('[DeleteAssignment] Error removing assignment:', removeError);
      res.status(500).json({ message: 'Error removing assignment', error: removeError.message });
    }
  } catch (error) {
    console.error('[DeleteAssignment] Unexpected error:', error);
    res.status(500).json({ message: 'Server error during assignment deletion', error: error.message });
  }
};

// Toggle publish status of an assignment
exports.toggleAssignmentPublish = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }
    const wasPublished = assignment.published;
    assignment.published = !assignment.published;
    await assignment.save();
    if (!wasPublished && assignment.published) {
      notifyAssignmentPublished({
        assignment,
        actor: req.user,
        requestId: req.id,
      }).catch((err) => console.error('assignment.published notification error:', err));
    }
    res.json({ success: true, published: assignment.published });
  } catch (err) {
    console.error('Toggle assignment publish error:', err);
    res.status(500).json({ success: false, message: 'Server error during publish toggle', error: err.message });
  }
};

/** Manual Canvas-style lock (blocks student submit; view still allowed). */
exports.lockAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }
    assignment.locked = true;
    await assignment.save();
    res.json({ success: true, locked: true, data: enrichAssignmentTotalPoints(assignment) });
  } catch (err) {
    console.error('Lock assignment error:', err);
    res.status(500).json({ success: false, message: 'Server error locking assignment', error: err.message });
  }
};

/** Clear manual lock (schedule dates still apply). */
exports.unlockAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }
    assignment.locked = false;
    await assignment.save();
    res.json({ success: true, locked: false, data: enrichAssignmentTotalPoints(assignment) });
  } catch (err) {
    console.error('Unlock assignment error:', err);
    res.status(500).json({ success: false, message: 'Server error unlocking assignment', error: err.message });
  }
};

exports.startTimedQuizAttempt = async (req, res) => {
  try {
    const attempt = await timedQuizAttemptService.startTimedQuizAttempt(req.user, req.params.id, {
      groupId: req.body.groupId,
    });
    res.json({ success: true, data: attempt });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

exports.getTimedQuizAttempt = async (req, res) => {
  try {
    const attempt = await timedQuizAttemptService.getTimedQuizAttempt(req.user, req.params.id, {
      groupId: req.query.groupId,
    });
    res.json({ success: true, data: attempt });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

exports.heartbeatTimedQuizAttempt = async (req, res) => {
  try {
    const attempt = await timedQuizAttemptService.heartbeatTimedQuizAttempt(req.user, req.params.id, {
      groupId: req.body.groupId,
      answers: req.body.answers,
    });
    res.json({ success: true, data: attempt });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
};

// Get all group assignments for a group set
exports.getGroupSetAssignments = async (req, res) => {
  try {
    const groupSetId = req.params.groupSetId;
    // Students see only what their teacher has published.
    const groupSet = mongoose.isValidObjectId(groupSetId)
      ? await GroupSet.findById(groupSetId).populate('course').lean()
      : null;
    if (!groupSet?.course) return res.status(404).json({ message: 'Group set not found' });
    if (!evaluateCourseAccess(req, groupSet.course, 'member').allowed) {
      return res.status(403).json({ message: 'Not authorized for this course' });
    }
    const isStaff = evaluateCourseAccess(req, groupSet.course, 'staff').allowed;
    const assignments = await Assignment.find({
      isGroupAssignment: true,
      groupSet: groupSetId,
      ...(isStaff ? {} : { published: true }),
    })
      .populate('createdBy', 'firstName lastName profilePicture')
      .sort({ createdAt: -1 });
    res.json(assignments);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get all group assignments for a course
exports.getCourseGroupAssignments = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const { treatAsStudent } = require('../services/studentView/visibility.service');
    const isStudent = treatAsStudent(req);
    // Start from this course's group sets, so that the school's other group work is never read.
    const groupSets = await GroupSet.find({ course: courseId }).select('name course').lean();
    const courseGroupAssignments = groupSets.length
      ? await Assignment.find({
          isGroupAssignment: true,
          groupSet: { $in: groupSets.map((set) => set._id) },
        })
          .populate({ path: 'groupSet', select: 'name course' })
          .populate('createdBy', 'firstName lastName profilePicture')
          .sort({ createdAt: -1 })
      : [];
    const now = new Date();
    // Apply student filter if needed
    const filteredAssignments = isStudent 
      ? courseGroupAssignments.filter(assignment => {
          if (!assignment.published) return false;
          if (!assignment.availableFrom) return true;
          const availableFrom = new Date(assignment.availableFrom);
          return !Number.isFinite(availableFrom.getTime()) || now >= availableFrom;
        })
      : courseGroupAssignments;
    res.json(filteredAssignments);
  } catch (error) {
    console.error('Error in getCourseGroupAssignments:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get all assignments with ungraded submissions for the logged-in teacher/admin
exports.getUngradedAssignmentsTodo = async (req, res) => {
  try {
    const userRole = permissionRole(req.user);
    if (userRole !== 'teacher' && userRole !== 'admin') {
      return res.status(403).json({ message: 'Not authorized' });
    }
    const results = await todoQueryService.getTeacherUngradedTodoItems(req.user._id);
    res.json(results);
  } catch (err) {
    console.error('Error in getUngradedAssignmentsTodo:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Get assignments due this week for the current student
exports.getStudentAssignmentsDueThisWeek = async (req, res) => {
  try {
    const userId = req.user._id;
    const now = new Date();
    const weekStart = startOfWeek(now, { weekStartsOn: 1 });
    const weekEnd = endOfDay(addDays(now, 7)); // the next seven days, so Monday's work shows on Sunday
    

    
    const courseIds = await require('../models/course.model').find({ students: userId, published: true }).distinct('_id');
    const [moduleIds, groupSetIds] = await Promise.all([
      Module.find({ course: { $in: courseIds } }).distinct('_id'),
      GroupSet.find({ course: { $in: courseIds } }).distinct('_id'),
    ]);

    // Find assignments where dueDate is this week and user is enrolled
    const assignments = await Assignment.find({
      dueDate: { $gte: weekStart, $lte: weekEnd },
      published: true,
      $or: [{ module: { $in: moduleIds } }, { groupSet: { $in: groupSetIds } }],
    })
      .populate({
        path: 'module',
        populate: {
          path: 'course',
          select: 'title'
        }
      })
      .sort({ dueDate: 1 })
      .lean();
    
    
    
    const submittedIds = await todoQueryService.getStudentSubmittedAssignmentIds(userId);
    const filtered = assignments.filter((a) => !submittedIds.has(a._id.toString()));
    
    
    
    res.json(filtered);
  } catch (err) {
    console.error('Error in getStudentAssignmentsDueThisWeek:', err);
    res.status(500).json({ error: err.message });
  }
};

// Get all items due this week for the current student (assignments + discussions)
exports.getAllItemsDueThisWeek = async (req, res) => {
  try {
    const allItems = await todoQueryService.getStudentDueAllItemsThisWeek(req.user._id);
    res.json(allItems);
  } catch (err) {
    console.error('Error in getAllItemsDueThisWeek:', err);
    res.status(500).json({ error: err.message });
  }
}; 

// Get assignment statistics for teachers
exports.getAssignmentStats = async (req, res) => {
  try {
    const assignmentId = req.params.id;
    const assignment = await Assignment.findById(assignmentId);
    
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    // Get all submissions for this assignment
    const allSubmissions = await Submission.find({ assignment: assignmentId })
      .populate('student', 'firstName lastName isTestStudent')
      .populate('group', 'name');

    // Phase 4: exclude Student View Test Student from analytics aggregates
    const {
      excludeTestStudentSubmissions,
    } = require('../services/studentView/testStudentFilter.service');
    const submissions = excludeTestStudentSubmissions(allSubmissions);

    // Calculate basic statistics
    const totalStudents = submissions.length;
    const submittedCount = submissions.filter(s => s.submittedAt).length;
    const averageGrade = totalStudents > 0 
      ? submissions.reduce((sum, s) => sum + (s.grade || 0), 0) / totalStudents 
      : 0;
    const averageTime = assignment.isTimedQuiz && totalStudents > 0
      ? submissions.reduce((sum, s) => sum + (s.timeSpent || 0), 0) / totalStudents
      : 0;

    // Calculate engagement metrics
    const engagementStats = {
      // Average time spent (for timed quizzes)
      averageTimeSpent: assignment.isTimedQuiz && totalStudents > 0
        ? submissions.reduce((sum, s) => sum + (s.timeSpent || 0), 0) / totalStudents
        : 0,
      
      // Attempts per student (count submissions per student)
      averageAttemptsPerStudent: totalStudents > 0
        ? submissions.length / totalStudents
        : 0,
      
      // Student activity patterns (submission times)
      submissionTimePatterns: submissions
        .filter(s => s.submittedAt)
        .map(s => ({
          hour: new Date(s.submittedAt).getHours(),
          dayOfWeek: new Date(s.submittedAt).getDay(),
          isLate: new Date(s.submittedAt) > new Date(assignment.dueDate)
        }))
    };

    // Calculate activity peak hours
    const hourCounts = {};
    engagementStats.submissionTimePatterns.forEach(pattern => {
      hourCounts[pattern.hour] = (hourCounts[pattern.hour] || 0) + 1;
    });
    const peakHour = Object.keys(hourCounts).reduce((a, b) => 
      hourCounts[a] > hourCounts[b] ? a : b, 0
    );

    // Calculate activity peak days
    const dayCounts = {};
    engagementStats.submissionTimePatterns.forEach(pattern => {
      dayCounts[pattern.dayOfWeek] = (dayCounts[pattern.dayOfWeek] || 0) + 1;
    });
    const peakDay = Object.keys(dayCounts).reduce((a, b) => 
      dayCounts[a] > dayCounts[b] ? a : b, 0
    );

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    // Calculate question statistics
    const questionStats = assignment.questions?.map((q, index) => {
      const questionSubmissions = submissions.filter((s) => hasMapFieldValue(s.answers, index));
      const correctCount = questionSubmissions.filter((s) => {
        const answer = readMapField(s.answers, index);
        if (q.type === 'multiple-choice') {
          return answer === q.options.find((opt) => opt.isCorrect)?.text;
        }
        return false; // For other question types, we can't determine correctness automatically
      }).length;
      
      return {
        questionIndex: index,
        correctCount,
        incorrectCount: questionSubmissions.length - correctCount,
        averagePoints: questionSubmissions.length > 0 
          ? (correctCount / questionSubmissions.length) * (q.points || 0)
          : 0
      };
    }) || [];

    const stats = {
      totalStudents,
      submittedCount,
      averageGrade,
      averageTime,
      questionStats,
      engagementStats: {
        averageTimeSpent: engagementStats.averageTimeSpent,
        averageAttemptsPerStudent: engagementStats.averageAttemptsPerStudent,
        peakHour: parseInt(peakHour),
        peakDay: dayNames[parseInt(peakDay)],
        lateSubmissions: engagementStats.submissionTimePatterns.filter(p => p.isLate).length,
        totalSubmissions: engagementStats.submissionTimePatterns.length
      }
    };

    res.json({ success: true, stats });
  } catch (error) {
    console.error('Error getting assignment stats:', error);
    res.status(500).json({ message: 'Error fetching assignment statistics' });
  }
}; 