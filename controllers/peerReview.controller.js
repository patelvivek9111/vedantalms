const { permissionRole } = require('../utils/roles');
const peerReviewService = require('../services/peerReview/peerReview.service');
const Assignment = require('../models/Assignment');
const Module = require('../models/module.model');
const Course = require('../models/course.model');

async function resolveCourseIdForAssignment(assignment) {
  if (assignment.module) {
    const mod = await Module.findById(assignment.module).select('course').lean();
    return mod?.course || null;
  }
  if (assignment.groupSet) {
    const GroupSet = require('../models/GroupSet');
    const gs = await GroupSet.findById(assignment.groupSet).select('course').lean();
    return gs?.course || null;
  }
  return null;
}

async function assertCanManagePeerReviews(req, assignment) {
  if (permissionRole(req.user) === 'admin') return true;
  if (permissionRole(req.user) !== 'teacher') {
    const err = new Error('Not authorized');
    err.statusCode = 403;
    throw err;
  }
  if (String(assignment.createdBy) === String(req.user._id)) return true;
  const courseId = await resolveCourseIdForAssignment(assignment);
  if (courseId) {
    const course = await Course.findById(courseId).select('teachers').lean();
    const teachers = (course?.teachers || []).map(String);
    if (teachers.includes(String(req.user._id))) return true;
  }
  const err = new Error('Not authorized to manage peer reviews for this assignment');
  err.statusCode = 403;
  throw err;
}

function handleError(res, err) {
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({ message: err.message || 'Peer review error' });
}

exports.listPeerReviews = async (req, res) => {
  try {
    const assignment = await peerReviewService.loadAssignment(req.params.id);
    peerReviewService.assertPeerEnabled(assignment);
    await assertCanManagePeerReviews(req, assignment);
    const board = await peerReviewService.getInstructorPeerReviewBoard(assignment._id);
    return res.json({
      data: {
        assignmentId: String(assignment._id),
        config: {
          peerReviews: assignment.peerReviews,
          automaticPeerReviews: assignment.automaticPeerReviews,
          peerReviewCount: assignment.peerReviewCount,
          anonymousPeerReviews: assignment.anonymousPeerReviews,
          intraGroupPeerReviews: assignment.intraGroupPeerReviews,
          peerReviewsAssignAt: assignment.peerReviewsAssignAt,
        },
        allocations: board.allocations,
        submittedPool: board.submittedPool,
        /** Canonical named submitters for UI — prefer this over deriving from IDs. */
        submitters: board.submitters,
        completionRule: assignment.rubric?.criteria?.length
          ? 'Complete the rubric to finish the peer review.'
          : 'Peer reviews will be considered complete when students have commented at least once.',
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.createPeerReview = async (req, res) => {
  try {
    const assignment = await peerReviewService.loadAssignment(req.params.id);
    peerReviewService.assertPeerEnabled(assignment);
    await assertCanManagePeerReviews(req, assignment);
    const assessorId = req.body.assessorId || req.body.reviewer_id || req.body.assessor_id;
    const revieweeId = req.body.userId || req.body.user_id || req.body.revieweeId;
    if (!assessorId || !revieweeId) {
      return res.status(400).json({ message: 'assessorId and userId are required' });
    }
    const row = await peerReviewService.allocateManual({
      assignmentId: assignment._id,
      assessorId,
      revieweeId,
      actor: req.user,
    });
    return res.status(201).json({ data: row });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.deletePeerReview = async (req, res) => {
  try {
    const assignment = await peerReviewService.loadAssignment(req.params.id);
    peerReviewService.assertPeerEnabled(assignment);
    await assertCanManagePeerReviews(req, assignment);
    const result = await peerReviewService.unassign(req.params.prid, req.user);
    return res.json({ data: result });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.autoAssignPeerReviews = async (req, res) => {
  try {
    const assignment = await peerReviewService.loadAssignment(req.params.id);
    peerReviewService.assertPeerEnabled(assignment);
    await assertCanManagePeerReviews(req, assignment);
    const result = await peerReviewService.allocateAutomatic(assignment._id, {
      force: req.body?.force === true,
    });
    const rows = await peerReviewService.listAllocations(assignment._id);
    return res.json({ data: { ...result, allocations: rows } });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.listMyPeerReviews = async (req, res) => {
  try {
    const { isActingAsTestStudent, limitationJson } = require('../services/studentView/limitations.service');
    if (isActingAsTestStudent(req)) {
      return res.status(403).json(limitationJson('peer_reviews'));
    }
    const assignment = await peerReviewService.loadAssignment(req.params.id);
    if (!assignment.peerReviews) {
      return res.json({ data: { allocations: [], config: { peerReviews: false } } });
    }
    peerReviewService.assertPeerEnabled(assignment);

    // Canvas: must submit own work first
    const Submission = require('../models/Submission');
    const own = await Submission.findOne({
      assignment: assignment._id,
      student: req.user._id,
      submittedAt: { $exists: true, $ne: null },
      attemptStatus: { $nin: ['in_progress'] },
    })
      .select('_id')
      .lean();

    if (!own && permissionRole(req.user) === 'student') {
      return res.json({
        data: {
          allocations: [],
          mustSubmitFirst: true,
          config: {
            peerReviews: true,
            anonymousPeerReviews: Boolean(assignment.anonymousPeerReviews),
          },
        },
      });
    }

    let rows = await peerReviewService.listForAssessor(assignment._id, req.user._id);
    if (assignment.anonymousPeerReviews && permissionRole(req.user) === 'student') {
      rows = rows.map((r) =>
        peerReviewService.maskAllocationForViewer(r, {
          viewerRole: 'student',
          anonymous: true,
        })
      );
    }
    return res.json({
      data: {
        allocations: rows,
        received: own ? await peerReviewService.listReceivedBy(assignment, req.user._id) : [],
        mustSubmitFirst: false,
        config: {
          peerReviews: true,
          anonymousPeerReviews: Boolean(assignment.anonymousPeerReviews),
          hasRubric: Boolean(assignment.rubric?.criteria?.length),
          completionRule: assignment.rubric?.criteria?.length
            ? 'Complete the rubric to finish the peer review.'
            : 'Leave at least one comment to finish the peer review.',
        },
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
};

async function enrichSubmissionFileNames(submission) {
  if (!submission || typeof submission !== 'object') return submission;
  const FileAsset = require('../models/fileAsset.model');
  const { extractFileAssetId, isMongoObjectId } = (() => {
    // Keep IDs in sync with frontend fileTypes helpers
    const MONGO = /^[a-f0-9]{24}$/i;
    return {
      isMongoObjectId: (v) => MONGO.test(String(v || '')),
      extractFileAssetId: (url) => {
        if (!url) return null;
        if (MONGO.test(String(url))) return String(url);
        const m = String(url).match(/\/api\/files\/([a-f0-9]{24})/i);
        return m ? m[1] : null;
      },
    };
  })();

  const ids = new Set();
  for (const id of submission.fileAssets || []) {
    const sid = typeof id === 'string' ? id : String(id?._id || '');
    if (isMongoObjectId(sid)) ids.add(sid);
  }
  for (const f of submission.files || []) {
    const sid = extractFileAssetId(typeof f === 'string' ? f : f?.url || f?.path || '');
    if (sid) ids.add(sid);
  }
  if (!ids.size) return submission;

  const assets = await FileAsset.find({ _id: { $in: [...ids] } })
    .select('originalName mimeType size')
    .lean();
  const byId = new Map(assets.map((a) => [String(a._id), a]));

  submission.clientFiles = [...ids].map((id) => {
    const a = byId.get(id);
    return {
      fileAssetId: id,
      url: `/api/files/${id}/download`,
      originalName: a?.originalName || 'attachment',
      name: a?.originalName || 'attachment',
      mimeType: a?.mimeType,
      size: a?.size,
    };
  });
  return submission;
}

exports.getPeerReviewForAssessor = async (req, res) => {
  try {
    const PeerReviewAllocation = require('../models/peerReviewAllocation.model');
    const allocation = await PeerReviewAllocation.findOne({
      _id: req.params.prid,
      deletedAt: null,
    })
      .populate('user', 'firstName lastName email')
      .populate('assessor', 'firstName lastName email')
      .populate(
        'submission',
        '_id student submissionText files fileAssets submittedAt answers'
      )
      .lean();
    if (!allocation) return res.status(404).json({ message: 'Peer review not found' });

    const assignment = await Assignment.findById(allocation.assignment);
    if (!assignment?.peerReviews) {
      return res.status(404).json({ message: 'Peer reviews not enabled' });
    }

    const isAssessor = String(allocation.assessor?._id || allocation.assessor) === String(req.user._id);
    const isTeacher = permissionRole(req.user) === 'teacher' || permissionRole(req.user) === 'admin';
    if (!isAssessor && !isTeacher) {
      return res.status(403).json({ message: 'Not authorized to view this peer review' });
    }

    if (allocation.submission && typeof allocation.submission === 'object') {
      allocation.submission = await enrichSubmissionFileNames(allocation.submission);
    }

    let row = allocation;
    if (assignment.anonymousPeerReviews && !isTeacher) {
      row = peerReviewService.maskAllocationForViewer(row, {
        viewerRole: 'student',
        anonymous: true,
      });
    }

    return res.json({
      data: {
        allocation: row,
        assignment: {
          _id: assignment._id,
          title: assignment.title,
          questions: peerReviewService.questionsForReviewer(assignment),
          rubric: assignment.rubric || null,
          anonymousPeerReviews: Boolean(assignment.anonymousPeerReviews),
          // Canvas: DocViewer annotate blocked when anonymous peer reviews
          allowDocViewerAnnotate: !assignment.anonymousPeerReviews,
        },
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.addPeerReviewComment = async (req, res) => {
  try {
    const { isActingAsTestStudent, limitationJson } = require('../services/studentView/limitations.service');
    if (isActingAsTestStudent(req)) {
      return res.status(403).json(limitationJson('peer_reviews'));
    }
    const row = await peerReviewService.addComment({
      allocationId: req.params.prid,
      authorId: req.user._id,
      body: req.body.body || req.body.text || req.body.comment,
    });
    if (row?.submission && typeof row.submission === 'object') {
      row.submission = await enrichSubmissionFileNames(row.submission);
    }
    return res.status(201).json({ data: row });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.savePeerReviewRubric = async (req, res) => {
  try {
    const { isActingAsTestStudent, limitationJson } = require('../services/studentView/limitations.service');
    if (isActingAsTestStudent(req)) {
      return res.status(403).json(limitationJson('peer_reviews'));
    }
    const row = await peerReviewService.saveRubricAssessment({
      allocationId: req.params.prid,
      authorId: req.user._id,
      rubricAssessment: req.body.rubricAssessment || req.body.assessment || {},
    });
    if (row?.submission && typeof row.submission === 'object') {
      row.submission = await enrichSubmissionFileNames(row.submission);
    }
    return res.json({ data: row });
  } catch (err) {
    return handleError(res, err);
  }
};
