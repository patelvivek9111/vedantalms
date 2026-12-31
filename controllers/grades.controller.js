const { permissionRole } = require('../utils/roles');
const mongoose = require('mongoose');
const Course = require('../models/course.model');
const Module = require('../models/module.model');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Thread = require('../models/thread.model');
const GroupSet = require('../models/GroupSet');
const {
  calculateFinalGradeWithWeightedGroups,
  getLetterGrade,
  resolveAssignmentGrade,
  buildGradesMapForStudent,
  EXCUSED_GRADE,
} = require('../utils/gradeCalculation');
const { getJson, setJson } = require('../utils/cache');
const { calculateCourseGradeForStudent, toStudentGradeApiResponse } = require('../services/gradeCalculation.service');
const { studentCourseGradeCacheKey } = require('../services/workflowCache.service');
const gradingPolicyService = require('../services/gradingPolicy.service');
const { generateResolvedPolicySnapshot } = require('../shared/grading/policySnapshot.cjs');
const { getGradingEngineVersion } = require('../shared/grading/gradingEngineVersion.cjs');
const gradebookHistoryService = require('../services/gradebookHistory.service');
const courseStudentGradeOverrideService = require('../services/courseStudentGradeOverride.service');
const gradeReleaseService = require('../services/gradeRelease.service');
const observability = require('../services/workflowObservability.service');
const discussionGradeVisibility = require('../services/discussionGradeVisibility.service');
const discussionReplyService = require('../services/discussionReply.service');
const { assignmentGradeCalcFields } = require('../utils/assignmentGradeCalcFields');

function submissionVisibleForStudent(submission, assignment) {
  if (!submission) return null;
  return gradeReleaseService.resolveStudentGradeVisibility(submission, assignment).scoreVisible
    ? submission
    : null;
}

// GET /api/grades/student/course/:courseId
exports.getStudentCourseGrade = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const studentId = req.user._id;
    const gradingPeriodId =
      req.query?.gradingPeriodId && req.query.gradingPeriodId !== 'all'
        ? String(req.query.gradingPeriodId)
        : null;

    const course = await Course.findById(courseId).lean();
    if (!course) return res.status(404).json({ message: 'Course not found' });

    const { resolved } = await gradingPolicyService.getCourseGradingContext(course);
    const { policyHash } = generateResolvedPolicySnapshot(resolved);
    const cacheKey = studentCourseGradeCacheKey(
      studentId,
      courseId,
      `${policyHash}:${getGradingEngineVersion()}:gp=${gradingPeriodId || 'all'}`
    );
    const cached = await getJson(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const gradeResult = await calculateCourseGradeForStudent(
      studentId,
      course,
      undefined,
      undefined,
      undefined,
      { gradingPeriodId }
    );

    const payload = toStudentGradeApiResponse(gradeResult);
    await setJson(cacheKey, payload, 60);
    res.json(payload);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/grades/student/summary?courseIds=id1,id2 — dashboard card percentages (batch)
exports.getStudentCourseGradesBatch = async (req, res) => {
  try {
    const raw = req.query.courseIds || req.query.ids || '';
    const courseIds = String(raw)
      .split(',')
      .map((id) => id.trim())
      .filter((id) => mongoose.Types.ObjectId.isValid(id));

    if (!courseIds.length) {
      return res.status(400).json({ message: 'courseIds query parameter is required' });
    }

    const maxBatch = parseInt(process.env.GRADES_STUDENT_SUMMARY_BATCH_MAX || '25', 10);
    if (courseIds.length > maxBatch) {
      return res.status(400).json({ message: `Maximum ${maxBatch} courseIds per request` });
    }

    const studentId = req.user._id;
    const userIdStr = String(studentId);

    const courses = await Course.find({ _id: { $in: courseIds } }).select('students').lean();
    const enrolledCourseIds = courseIds.filter((courseId) => {
      const course = courses.find((row) => String(row._id) === String(courseId));
      if (!course) return false;
      return (course.students || []).some(
        (student) => String(student?._id || student) === userIdStr
      );
    });

    const dashboardGradeSummary = require('../services/dashboardGradeSummary.service');
    const grades = await dashboardGradeSummary.readStudentSummariesBatch(
      studentId,
      enrolledCourseIds
    );

    courseIds.forEach((courseId) => {
      const id = String(courseId);
      if (!grades[id]) {
        grades[id] = { totalPercent: null, letterGrade: '' };
      }
    });

    dashboardGradeSummary.scheduleStaleRefreshesForStudent(studentId, enrolledCourseIds);

    res.json({ grades });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/grades/student/course/:courseId/legacy
exports.getStudentCourseGradeLegacy = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const studentId = req.user._id;

    // Fetch course with groups and gradeScale
    const course = await Course.findById(courseId);
    if (!course) return res.status(404).json({ message: 'Course not found' });
    const groups = course.groups || [];
    const gradeScale = course.gradeScale || [];

    // Fetch all modules for the course
    const modules = await Module.find({ course: courseId }).select('_id title').sort({ createdAt: 1 });
    const moduleIds = modules.map(m => m._id);

    // Fetch all assignments for these modules
    const assignments = await Assignment.find({ module: { $in: moduleIds } });

    // Scope group assignments to this course's group sets (avoid global isGroupAssignment scan).
    const courseGroupSets = await GroupSet.find({ course: courseId }).select('_id').lean();
    const groupAssignments =
      courseGroupSets.length > 0
        ? await Assignment.find({
            isGroupAssignment: true,
            groupSet: { $in: courseGroupSets.map((g) => g._id) },
          }).populate('groupSet')
        : [];

    // Fetch all submissions for this student for regular assignments
    const assignmentIds = assignments.map(a => a._id);
    const regularSubmissions = await Submission.find({
      assignment: { $in: assignmentIds },
      student: studentId
    });
    
    // Batch group membership + group submissions (2 queries instead of 2×N).
    const { loadGroupSubmissionsForStudent } = require('../services/gradeCalculationInputs.service');
    const groupSubmissions = await loadGroupSubmissionsForStudent(groupAssignments, studentId);

    // Combine all submissions
    const allSubmissions = [...regularSubmissions, ...groupSubmissions];
    const submissionMap = {};
    allSubmissions.forEach(sub => {
      submissionMap[sub.assignment.toString()] = sub;
    });

    // Fetch all graded discussions (threads) for the course
    const threads = await Thread.find({ course: courseId, isGraded: true, deletedAt: null });
    const repliedThreadIds = await discussionReplyService.batchThreadIdsRepliedByUser(
      threads.map((t) => t._id),
      studentId
    );
    const discussionAssignments = [];
    for (const thread of threads) {
      const studentGradeObj = discussionGradeVisibility.discussionGradeForTotals(thread, studentId);
      const hasSubmitted = repliedThreadIds.has(String(thread._id));
      discussionAssignments.push({
        _id: thread._id,
        title: thread.title,
        group: thread.group || 'Discussions',
        totalPoints: thread.totalPoints || 0,
        isDiscussion: true,
        published: thread.published !== false,
        grade: resolveAssignmentGrade({ discussionGradeRow: studentGradeObj || null }),
        dueDate: thread.dueDate || null,
        hasSubmitted,
        gradeVisibility: discussionGradeVisibility.resolveDiscussionGradeVisibility(
          thread,
          discussionGradeVisibility.findStudentGrade(thread, studentId)
        )
      });
    }

    const allAssignments = [
      ...assignments.map(a => ({
        _id: a._id,
        title: a.title,
        group: a.group,
        totalPoints: a.totalPoints || 0,
        questions: a.questions,
        isDiscussion: false,
        assignment: a,
        dueDate: a.dueDate,
        published: a.published,
        ...assignmentGradeCalcFields(a),
        grade: resolveAssignmentGrade({
          submission: submissionVisibleForStudent(submissionMap[a._id.toString()], a)
        })
      })),
      ...groupAssignments.map(a => {
        const submission = submissionMap[a._id.toString()];
        const visibleSubmission = submissionVisibleForStudent(submission, a);
        
        return {
          _id: a._id,
          title: a.title,
          group: a.group,
          totalPoints: a.totalPoints || 0,
          questions: a.questions,
          isDiscussion: false,
          assignment: a,
          dueDate: a.dueDate,
          published: a.published,
          ...assignmentGradeCalcFields(a),
          grade: visibleSubmission
            ? resolveAssignmentGrade({
                submission: {
                  ...visibleSubmission,
                  _memberStudentId: studentId
                }
              })
            : null
        };
      }),
      ...discussionAssignments
    ];

    const sid = String(studentId);
    const grades = {};
    buildGradesMapForStudent(grades, sid, allAssignments);

    const gradeResult = await calculateCourseGradeForStudent(
      sid,
      course,
      allAssignments,
      grades,
      submissionMap
    );

    res.json(toStudentGradeApiResponse(gradeResult));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/grades/course/:courseId/gradebook/history
exports.getGradebookCellHistory = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const { studentId, assignmentId, limit } = req.query;
    // Grade history shows every past score and who changed it (name and email),
    // so it is limited to the course's grading staff: instructor, course TA, and
    // admin / registrar / department admin of the course's own school.
    // This check always applies; it does not depend on COURSE_ACCESS_MODE.
    const badId = [courseId, studentId, assignmentId].some(
      (id) => id != null && id !== '' && !mongoose.Types.ObjectId.isValid(String(id))
    );
    if (badId) return res.status(400).json({ success: false, message: 'Invalid id' });
    const course = await Course.findById(courseId)
      .select('instructor teachingAssistants students rootAccountId')
      .lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });
    if (permissionRole(req.user) !== 'platform_admin') {
      const { evaluateCourseAccess } = require('../services/courseAccess.service');
      const { isCourseGradingStaff } = require('../middleware/academicPermissions');
      const userSchool = req.user?.rootAccountId ? String(req.user.rootAccountId) : null;
      const courseSchool = course.rootAccountId ? String(course.rootAccountId) : null;
      const crossSchool =
        evaluateCourseAccess(req, course, 'staff').reason === 'cross_tenant' ||
        (userSchool && courseSchool && userSchool !== courseSchool);
      if (crossSchool) return res.status(404).json({ success: false, message: 'Course not found' });
      if (!isCourseGradingStaff(req.user, course)) {
        const ferpaAudit = require('../services/ferpaAudit.service');
        await ferpaAudit
          .recordAccessDenied(req, {
            reason: 'gradebook_history_access_denied',
            entityType: 'course',
            entityId: courseId,
          })
          .catch(() => {});
        return res.status(403).json({ success: false, message: 'Not authorized' });
      }
    }
    const history = await gradebookHistoryService.listCellHistory({
      courseId,
      studentId,
      assignmentId,
      limit: limit ? Number(limit) : 50,
    });
    res.json({ success: true, data: history });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Final-grade overrides replace a student's computed course grade, so only the
 * people who may post grades for this course may read or change them: the
 * course's instructor, or school staff (admin, registrar, department admin) of
 * the course's own school. Platform admins are allowed. This check always
 * applies; it does not depend on COURSE_ACCESS_MODE.
 *
 * Sends the response and returns null when the caller is not allowed.
 */
async function loadCourseForGradeOverride(req, res) {
  const { courseId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(courseId) || !mongoose.Types.ObjectId.isValid(req.params.studentId)) {
    res.status(400).json({ success: false, message: 'Invalid course or student id' });
    return null;
  }
  const course = await Course.findById(courseId)
    .select('instructor teachingAssistants students rootAccountId')
    .lean();
  if (!course) {
    res.status(404).json({ success: false, message: 'Course not found' });
    return null;
  }
  if (permissionRole(req.user) === 'platform_admin') return course;

  const { evaluateCourseAccess } = require('../services/courseAccess.service');
  const { canPostGrades } = require('../middleware/academicPermissions');
  const tenant = evaluateCourseAccess(req, course, 'staff');
  const userSchool = req.user?.rootAccountId ? String(req.user.rootAccountId) : null;
  const courseSchool = course.rootAccountId ? String(course.rootAccountId) : null;
  if (tenant.reason === 'cross_tenant' || (userSchool && courseSchool && userSchool !== courseSchool)) {
    // Same answer as a missing course, so other schools' ids are not confirmed.
    res.status(404).json({ success: false, message: 'Course not found' });
    return null;
  }
  if (!canPostGrades(req.user, course)) {
    const ferpaAudit = require('../services/ferpaAudit.service');
    await ferpaAudit
      .recordAccessDenied(req, {
        reason: 'grade_override_access_denied',
        entityType: 'course',
        entityId: courseId,
      })
      .catch(() => {});
    res.status(403).json({ success: false, message: 'Not authorized' });
    return null;
  }
  return course;
}

// GET /api/grades/course/:courseId/students/:studentId/grade-override
exports.getStudentGradeOverride = async (req, res) => {
  try {
    const { courseId, studentId } = req.params;
    if (!(await loadCourseForGradeOverride(req, res))) return;
    const override = await courseStudentGradeOverrideService.getActiveOverride(courseId, studentId);
    res.json({ success: true, data: override });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/grades/course/:courseId/students/:studentId/grade-override
exports.setStudentGradeOverride = async (req, res) => {
  try {
    const { courseId, studentId } = req.params;
    const course = await loadCourseForGradeOverride(req, res);
    if (!course) return;
    const { isActivelyEnrolled } = require('../services/registrar/rosterRead.service');
    if (!(await isActivelyEnrolled(studentId, courseId, { rootAccountId: course.rootAccountId }))) {
      return res.status(404).json({ success: false, message: 'Student is not enrolled in this course' });
    }
    const { finalPercent, letterGrade, reason } = req.body || {};
    if (finalPercent == null || !Number.isFinite(Number(finalPercent))) {
      return res.status(400).json({ success: false, message: 'finalPercent is required' });
    }
    const override = await courseStudentGradeOverrideService.setFinalGradeOverride(
      courseId,
      studentId,
      { finalPercent: Number(finalPercent), letterGrade, reason },
      req.user._id
    );
    await require('../services/workflowCache.service').invalidateStudentCourseGrade(studentId, courseId);
    res.json({ success: true, data: override });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE /api/grades/course/:courseId/students/:studentId/grade-override
exports.clearStudentGradeOverride = async (req, res) => {
  try {
    const { courseId, studentId } = req.params;
    if (!(await loadCourseForGradeOverride(req, res))) return;
    await courseStudentGradeOverrideService.clearFinalGradeOverride(courseId, studentId);
    await require('../services/workflowCache.service').invalidateStudentCourseGrade(studentId, courseId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/grades/course/:courseId/average
exports.getCourseClassAverage = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const userId = req.user._id;

    const course = await Course.findById(courseId).select('instructor').lean();
    if (!course) return res.status(404).json({ message: 'Course not found' });

    const instructorId =
      course.instructor && typeof course.instructor === 'object' && course.instructor._id
        ? String(course.instructor._id)
        : String(course.instructor || '');
    const isInstructor = instructorId === userId.toString();
    const isAdmin = permissionRole(req.user) === 'admin';
    if (!isInstructor && !isAdmin) {
      return res.status(403).json({ message: 'Not authorized to view class average' });
    }

    const dashboardGradeSummary = require('../services/dashboardGradeSummary.service');
    const payload = (await dashboardGradeSummary.readClassAveragesBatch([courseId]))[
      String(courseId)
    ] || { average: null, studentCount: 0, gradedCount: 0 };
    dashboardGradeSummary.scheduleStaleClassAverageRefreshes([courseId]);
    res.json(payload);
  } catch (error) {
    console.error('Error calculating class average:', error);
    res.status(500).json({ message: error.message });
  }
};

// GET /api/grades/courses/averages?courseIds=id1,id2
exports.getCourseClassAveragesBatch = async (req, res) => {
  try {
    const raw = req.query.courseIds || req.query.ids || '';
    const courseIds = String(raw)
      .split(',')
      .map((id) => id.trim())
      .filter((id) => mongoose.Types.ObjectId.isValid(id));

    if (!courseIds.length) {
      return res.status(400).json({ message: 'courseIds query parameter is required' });
    }

    const maxBatch = parseInt(process.env.GRADES_AVERAGE_BATCH_MAX || '25', 10);
    if (courseIds.length > maxBatch) {
      return res.status(400).json({ message: `Maximum ${maxBatch} courseIds per request` });
    }

    const userId = String(req.user._id);
    const isAdmin = permissionRole(req.user) === 'admin';

    if (!isAdmin) {
      const courses = await Course.find({ _id: { $in: courseIds } }).select('instructor').lean();
      const authorized = courses.filter((course) => {
        const instructorId =
          course.instructor && typeof course.instructor === 'object' && course.instructor._id
            ? String(course.instructor._id)
            : String(course.instructor || '');
        return instructorId === userId;
      });
      if (authorized.length !== courseIds.length) {
        return res.status(403).json({ message: 'Not authorized to view one or more course averages' });
      }
    }

    const dashboardGradeSummary = require('../services/dashboardGradeSummary.service');
    const averages = await dashboardGradeSummary.readClassAveragesBatch(courseIds);
    dashboardGradeSummary.scheduleStaleClassAverageRefreshes(courseIds);

    res.json({ averages });
  } catch (error) {
    console.error('Error calculating batch class averages:', error);
    res.status(500).json({ message: error.message });
  }
};

// GET /api/grades/course/:courseId/gradebook?page&pageSize
exports.getCourseGradebook = async (req, res) => {
  try {
    const startedAt = Date.now();
    const courseId = req.params.courseId;
    const course = await Course.findById(courseId).select('instructor students').lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });

    const { canViewCourseGrades } = require('../middleware/academicPermissions');
    if (!canViewCourseGrades(req.user, course)) {
      const ferpaAudit = require('../services/ferpaAudit.service');
      await ferpaAudit.recordAccessDenied(req, {
        reason: 'gradebook_access_denied',
        entityType: 'course',
        entityId: courseId,
      }).catch(() => {});
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const { getCourseGradebookPage } = require('../services/gradebookData.service');
    const data = await getCourseGradebookPage(courseId, {
      page: req.query.page,
      pageSize: req.query.pageSize,
      gradingPeriodId:
        req.query?.gradingPeriodId && req.query.gradingPeriodId !== 'all'
          ? String(req.query.gradingPeriodId)
          : null,
    });
    if (permissionRole(req.user) === 'student') {
      const sid = String(req.user._id);
      data.students = (data.students || []).filter((student) => String(student._id) === sid);
      data.grades = data.grades?.[sid] ? { [sid]: data.grades[sid] } : {};
      data.submissionMap = Object.fromEntries(
        Object.entries(data.submissionMap || {}).filter(([key]) => key.startsWith(`${sid}_`))
      );
      data.cellMeta = data.cellMeta?.[sid] ? { [sid]: data.cellMeta[sid] } : {};
      data.assignments = (data.assignments || []).map((assignment) => {
        if (!assignment.isDiscussion) return assignment;
        const row = discussionGradeVisibility.findStudentGrade(assignment, sid);
        return {
          ...assignment,
          studentGrades: discussionGradeVisibility.filterStudentGradesForUser(assignment, req.user),
          grade: discussionGradeVisibility.discussionGradeForTotals(assignment, sid)
            ? resolveAssignmentGrade({ discussionGradeRow: row })
            : null,
          gradeVisibility: discussionGradeVisibility.resolveDiscussionGradeVisibility(assignment, row),
        };
      });
      for (const assignment of data.assignments || []) {
        if (!assignment.isDiscussion) continue;
        if (!assignment.gradeVisibility?.scoreVisible && data.grades[sid]) {
          delete data.grades[sid][String(assignment._id)];
        }
      }
    }
    observability.metric('gradebook_page_latency', {
      courseId,
      durationMs: Date.now() - startedAt,
      page: data.pagination?.page,
      pageSize: data.pagination?.pageSize,
      assignmentCount: data.assignments?.length || 0,
      studentCount: data.students?.length || 0,
    });

    res.json({ success: true, data });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

// POST /api/grades/course/:courseId/gradebook/export
exports.enqueueGradebookExport = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const course = await Course.findById(courseId).select('instructor students').lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });

    const { canViewCourseGrades } = require('../middleware/academicPermissions');
    if (!canViewCourseGrades(req.user, course)) {
      const ferpaAudit = require('../services/ferpaAudit.service');
      await ferpaAudit.recordAccessDenied(req, {
        reason: 'gradebook_export_denied',
        entityType: 'course',
        entityId: courseId,
      }).catch(() => {});
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const gradingPeriodId =
      req.body?.gradingPeriodId && req.body.gradingPeriodId !== 'all'
        ? String(req.body.gradingPeriodId)
        : null;

    const jobQueueService = require('../services/jobQueue.service');
    const ferpaAudit = require('../services/ferpaAudit.service');
    const { job, async: isAsync } = await jobQueueService.enqueueJob(
      'export.gradebook',
      { courseId: String(courseId), ...(gradingPeriodId ? { gradingPeriodId } : {}) },
      req.user
    );
    await ferpaAudit.recordExportRequest(req, {
      courseId,
      jobId: job._id,
      type: 'export.gradebook',
    }).catch(() => {});

    const downloadUrl =
      job.status === 'completed' && job.downloadToken
        ? `/api/jobs/${job._id}/download?token=${job.downloadToken}`
        : null;

    res.status(isAsync ? 202 : 200).json({
      success: true,
      data: {
        jobId: job._id,
        status: job.status,
        async: isAsync,
        result: job.result,
        downloadUrl,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/grades/course/:courseId/transcript/regenerate
exports.regenerateTranscriptSnapshots = async (req, res) => {
  try {
    const courseId = req.params.courseId;
    const course = await Course.findById(courseId).select('instructor').lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });

    const { canRecomputeGrades } = require('../middleware/academicPermissions');
    if (!canRecomputeGrades(req.user)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const jobQueueService = require('../services/jobQueue.service');
    const { job, async: isAsync } = await jobQueueService.enqueueJob(
      'transcript.regenerate',
      {
        courseId: String(courseId),
        term: req.body.term,
        year: req.body.year,
      },
      req.user
    );

    res.status(isAsync ? 202 : 200).json({
      success: true,
      data: { jobId: job._id, status: job.status, async: isAsync, result: job.result },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};