const PeerReviewAllocation = require('../../models/peerReviewAllocation.model');
const Assignment = require('../../models/Assignment');
const Submission = require('../../models/Submission');
const Group = require('../../models/Group');
const { isPeerReviewsEnabled } = require('./flags.service');
const {
  asId,
  resolveUsersByIds,
  toPublicUser,
  getUserModel,
} = require('./resolveUsers.service');

// Register User early so any remaining .populate('student'|'assessor'|'user') calls succeed.
getUserModel();

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function loadAssignment(assignmentId) {
  const assignment = await Assignment.findById(assignmentId);
  if (!assignment) throw httpError('Assignment not found', 404);
  return assignment;
}

function assertPeerEnabled(assignment) {
  if (!isPeerReviewsEnabled()) {
    throw httpError('Peer reviews are disabled on this platform', 403);
  }
  if (!assignment.peerReviews) {
    throw httpError('Peer reviews are not enabled for this assignment', 400);
  }
}

/**
 * Submitted pool with guaranteed student identity objects.
 * Never relies on mongoose populate alone (User model may not be registered yet).
 */
async function getSubmittedPool(assignmentId) {
  const rows = await Submission.find({
    assignment: assignmentId,
    submittedAt: { $exists: true, $ne: null },
    attemptStatus: { $nin: ['in_progress'] },
  })
    .select('_id student group submittedAt')
    .lean();

  const userMap = await resolveUsersByIds(rows.map((r) => r.student));
  // Phase 4: never put Student View Test Student into peer-review pools
  return rows
    .map((r) => {
      const sid = asId(r.student);
      const resolved = userMap.get(sid);
      if (resolved?.isTestStudent) return null;
      return {
        _id: r._id,
        group: r.group,
        submittedAt: r.submittedAt,
        student: toPublicUser(resolved) || { _id: sid, firstName: '', lastName: '', email: '' },
      };
    })
    .filter(Boolean);
}

/** Instructor dashboard payload: submitters + allocations with hydrated names. */
async function getInstructorPeerReviewBoard(assignmentId) {
  const [pool, allocations] = await Promise.all([
    getSubmittedPool(assignmentId),
    listAllocations(assignmentId),
  ]);

  const submitters = [];
  const seen = new Set();
  for (const row of pool) {
    const sid = asId(row.student);
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);
    submitters.push(row.student);
  }
  submitters.sort((a, b) =>
    `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, undefined, {
      sensitivity: 'base',
    })
  );

  return { submittedPool: pool, submitters, allocations };
}

async function listAllocations(assignmentId, { includeDeleted = false } = {}) {
  const filter = { assignment: assignmentId };
  if (!includeDeleted) filter.deletedAt = null;
  const rows = await PeerReviewAllocation.find(filter)
    .populate('submission', '_id student submittedAt')
    .sort({ createdAt: 1 })
    .lean();

  const userMap = await resolveUsersByIds([
    ...rows.map((r) => r.assessor),
    ...rows.map((r) => r.user),
  ]);

  return rows.map((r) => ({
    ...r,
    assessor: toPublicUser(userMap.get(asId(r.assessor))) || r.assessor,
    user: toPublicUser(userMap.get(asId(r.user))) || r.user,
  }));
}

async function listForAssessor(assignmentId, assessorId) {
  const rows = await PeerReviewAllocation.find({
    assignment: assignmentId,
    assessor: assessorId,
    deletedAt: null,
  })
    .populate('submission', '_id student submissionText files fileAssets submittedAt')
    .sort({ createdAt: 1 })
    .lean();

  const userMap = await resolveUsersByIds(rows.map((r) => r.user));
  return rows.map((r) => ({
    ...r,
    user: toPublicUser(userMap.get(asId(r.user))) || r.user,
  }));
}

/** Finished reviews of this student's own work, for the student to read. */
async function listReceivedBy(assignment, studentId) {
  const rows = await PeerReviewAllocation.find({
    assignment: assignment._id,
    user: studentId,
    workflowState: 'completed',
    deletedAt: null,
  })
    .sort({ completedAt: 1 })
    .lean();
  const userMap = await resolveUsersByIds(rows.map((r) => r.assessor));
  return rows.map((r) => {
    const person = toPublicUser(userMap.get(asId(r.assessor)));
    const name = person ? `${person.firstName || ''} ${person.lastName || ''}`.trim() : '';
    return {
      _id: r._id,
      reviewer: assignment.anonymousPeerReviews ? 'A classmate' : name || 'A classmate',
      completedAt: r.completedAt,
      comments: (r.comments || []).map((c) => ({ body: c.body, createdAt: c.createdAt })),
      rubricAssessment: r.rubricAssessment || null,
    };
  });
}

/** The questions a reviewer needs to follow the answers, without the correct ones. */
function questionsForReviewer(assignment) {
  return (assignment.questions || []).map((q) => ({
    text: q.text,
    type: q.type,
    leftItems: (q.leftItems || []).map((x) => x.text),
  }));
}

async function groupMemberIdsForUser(groupSetId, userId) {
  if (!groupSetId) return new Set();
  const groups = await Group.find({ groupSet: groupSetId }).select('members').lean();
  for (const g of groups) {
    const memberIds = (g.members || []).map((m) => String(m));
    if (memberIds.includes(String(userId))) return new Set(memberIds);
  }
  return new Set();
}

/**
 * Manual allocate: assessor reviews reviewee's submission.
 */
async function allocateManual({ assignmentId, assessorId, revieweeId, actor }) {
  const assignment = await loadAssignment(assignmentId);
  assertPeerEnabled(assignment);

  if (String(assessorId) === String(revieweeId)) {
    throw httpError('Students cannot be assigned to review themselves', 400);
  }

  const submission = await Submission.findOne({
    assignment: assignmentId,
    student: revieweeId,
    submittedAt: { $exists: true, $ne: null },
    attemptStatus: { $nin: ['in_progress'] },
  }).sort({ submittedAt: -1 });

  if (!submission) {
    throw httpError('Reviewee has not submitted this assignment yet', 400);
  }

  const existing = await PeerReviewAllocation.findOne({
    assignment: assignmentId,
    assessor: assessorId,
    user: revieweeId,
    deletedAt: null,
  });
  if (existing) {
    throw httpError('This peer review allocation already exists', 409);
  }

  const doc = await PeerReviewAllocation.create({
    assignment: assignmentId,
    assessor: assessorId,
    user: revieweeId,
    submission: submission._id,
    workflowState: 'assigned',
    rootAccountId: assignment.rootAccountId,
    accountId: assignment.accountId || assignment.rootAccountId,
  });

  const created = await PeerReviewAllocation.findById(doc._id)
    .populate('submission', '_id student submittedAt')
    .lean();
  const userMap = await resolveUsersByIds([created.assessor, created.user]);
  return {
    ...created,
    assessor: toPublicUser(userMap.get(asId(created.assessor))) || created.assessor,
    user: toPublicUser(userMap.get(asId(created.user))) || created.user,
  };
}

async function unassign(allocationId, actor) {
  const doc = await PeerReviewAllocation.findOne({ _id: allocationId, deletedAt: null });
  if (!doc) throw httpError('Peer review allocation not found', 404);
  doc.deletedAt = new Date();
  await doc.save();
  return { id: String(doc._id), deleted: true };
}

/**
 * Deterministic round-robin allocator among submitters.
 * - No self-review
 * - Skip existing pairs
 * - Respect peerReviewCount per assessor
 * - Intra-group: when false (default) and group assignment, exclude same-group members
 */
async function allocateAutomatic(assignmentId, { force = false } = {}) {
  const assignment = await loadAssignment(assignmentId);
  assertPeerEnabled(assignment);

  if (!assignment.automaticPeerReviews && !force) {
    throw httpError('Automatic peer reviews are not enabled for this assignment', 400);
  }

  const assignAt = assignment.peerReviewsAssignAt || assignment.dueDate;
  if (!force && assignAt && new Date(assignAt).getTime() > Date.now()) {
    return { created: [], skipped: 'assign_at_not_reached', assignAt };
  }

  const pool = await getSubmittedPool(assignmentId);
  if (pool.length < 2) {
    return { created: [], skipped: 'insufficient_submitters' };
  }

  const existing = await PeerReviewAllocation.find({
    assignment: assignmentId,
    deletedAt: null,
  })
    .select('assessor user')
    .lean();

  const existingPairs = new Set(existing.map((e) => `${e.assessor}:${e.user}`));
  const countByAssessor = new Map();
  for (const e of existing) {
    const k = String(e.assessor);
    countByAssessor.set(k, (countByAssessor.get(k) || 0) + 1);
  }

  const need = Math.max(1, Number(assignment.peerReviewCount) || 1);
  const sorted = [...pool].sort((a, b) =>
    asId(a.student).localeCompare(asId(b.student))
  );
  const created = [];

  // Preload group memberships once for group assignments
  const groupMembersByStudent = new Map();
  if (assignment.isGroupAssignment && assignment.groupSet && !assignment.intraGroupPeerReviews) {
    for (const sub of sorted) {
      const sid = asId(sub.student);
      if (!groupMembersByStudent.has(sid)) {
        groupMembersByStudent.set(sid, await groupMemberIdsForUser(assignment.groupSet, sid));
      }
    }
  }

  for (let i = 0; i < sorted.length; i += 1) {
    const assessorSub = sorted[i];
    const assessorId = asId(assessorSub.student);
    let have = countByAssessor.get(assessorId) || 0;
    if (have >= need) continue;

    const sameGroup = groupMembersByStudent.get(assessorId) || new Set();

    // Walk candidates starting after assessor (round-robin)
    for (let step = 1; step < sorted.length && have < need; step += 1) {
      const revieweeSub = sorted[(i + step) % sorted.length];
      const revieweeId = asId(revieweeSub.student);
      if (revieweeId === assessorId) continue;
      if (!assignment.intraGroupPeerReviews && sameGroup.size && sameGroup.has(revieweeId)) {
        continue;
      }
      const pairKey = `${assessorId}:${revieweeId}`;
      if (existingPairs.has(pairKey)) continue;

      try {
        const doc = await PeerReviewAllocation.create({
          assignment: assignmentId,
          assessor: assessorId,
          user: revieweeId,
          submission: revieweeSub._id,
          workflowState: 'assigned',
          rootAccountId: assignment.rootAccountId,
          accountId: assignment.accountId || assignment.rootAccountId,
        });
        existingPairs.add(pairKey);
        have += 1;
        countByAssessor.set(assessorId, have);
        created.push(doc);
      } catch (err) {
        if (err && err.code === 11000) continue;
        throw err;
      }
    }
  }

  return { created: created.map((c) => String(c._id)), skipped: null };
}

/**
 * Hook after a student submits — run auto allocator when configured.
 */
async function onSubmissionCreated(assignmentId) {
  try {
    if (!isPeerReviewsEnabled()) return null;
    const assignment = await Assignment.findById(assignmentId).select(
      'peerReviews automaticPeerReviews peerReviewsAssignAt dueDate'
    );
    if (!assignment?.peerReviews || !assignment.automaticPeerReviews) return null;
    return allocateAutomatic(assignmentId);
  } catch (err) {
    // Never break submit path
    console.error('[peerReview] onSubmissionCreated failed:', err.message);
    return { error: err.message };
  }
}

function computeCompletion({ allocation, assignment }) {
  const hasComment = Array.isArray(allocation.comments) && allocation.comments.length > 0;
  const hasRubric =
    assignment?.rubric?.criteria?.length > 0 &&
    allocation.rubricAssessment &&
    typeof allocation.rubricAssessment === 'object' &&
    Object.keys(allocation.rubricAssessment).length > 0;

  // Canvas: if rubric attached, completing rubric is enough; else need ≥1 comment
  if (assignment?.rubric?.criteria?.length) {
    return Boolean(hasRubric);
  }
  return hasComment;
}

/** Reload allocation with submission + hydrated names for UI responses. */
async function loadAllocationForResponse(allocationId, { anonymous = false, viewerRole = 'student' } = {}) {
  const row = await PeerReviewAllocation.findOne({ _id: allocationId, deletedAt: null })
    .populate('submission', '_id student submissionText files fileAssets submittedAt answers')
    .lean();
  if (!row) return null;

  const userMap = await resolveUsersByIds([row.assessor, row.user]);
  let out = {
    ...row,
    assessor: toPublicUser(userMap.get(asId(row.assessor))) || row.assessor,
    user: toPublicUser(userMap.get(asId(row.user))) || row.user,
  };
  if (anonymous && viewerRole !== 'teacher' && viewerRole !== 'admin') {
    out = maskAllocationForViewer(out, { viewerRole, anonymous: true });
  }
  return out;
}

async function addComment({ allocationId, authorId, body }) {
  const text = String(body || '').trim();
  if (!text) throw httpError('Comment text is required', 400);

  const allocation = await PeerReviewAllocation.findOne({ _id: allocationId, deletedAt: null });
  if (!allocation) throw httpError('Peer review allocation not found', 404);
  if (String(allocation.assessor) !== String(authorId)) {
    throw httpError('Only the assigned reviewer can comment on this peer review', 403);
  }

  allocation.comments.push({ author: authorId, body: text, createdAt: new Date() });
  const assignment = await Assignment.findById(allocation.assignment).select(
    'rubric peerReviews anonymousPeerReviews'
  );
  if (computeCompletion({ allocation, assignment })) {
    allocation.workflowState = 'completed';
    allocation.completedAt = allocation.completedAt || new Date();
  }
  await allocation.save();
  return loadAllocationForResponse(allocation._id, {
    anonymous: Boolean(assignment?.anonymousPeerReviews),
    viewerRole: 'student',
  });
}

async function saveRubricAssessment({ allocationId, authorId, rubricAssessment }) {
  const allocation = await PeerReviewAllocation.findOne({ _id: allocationId, deletedAt: null });
  if (!allocation) throw httpError('Peer review allocation not found', 404);
  if (String(allocation.assessor) !== String(authorId)) {
    throw httpError('Only the assigned reviewer can assess this peer review', 403);
  }

  allocation.rubricAssessment = rubricAssessment;
  const assignment = await Assignment.findById(allocation.assignment).select(
    'rubric peerReviews anonymousPeerReviews'
  );
  if (computeCompletion({ allocation, assignment })) {
    allocation.workflowState = 'completed';
    allocation.completedAt = allocation.completedAt || new Date();
  }
  await allocation.save();
  return loadAllocationForResponse(allocation._id, {
    anonymous: Boolean(assignment?.anonymousPeerReviews),
    viewerRole: 'student',
  });
}

/**
 * Mask identities for anonymous peer reviews (students only).
 * Instructors always see real names.
 */
function maskAllocationForViewer(allocation, { viewerRole, anonymous }) {
  if (!anonymous || viewerRole === 'teacher' || viewerRole === 'admin') {
    return allocation;
  }
  const out = { ...allocation };
  if (out.user && typeof out.user === 'object') {
    out.user = {
      _id: out.user._id,
      firstName: 'Anonymous',
      lastName: 'Student',
      email: undefined,
      anonymous: true,
    };
  }
  if (out.assessor && typeof out.assessor === 'object') {
    // Reviewee viewing comments: hide assessor identity
    out.assessor = {
      _id: out.assessor._id,
      firstName: 'Anonymous',
      lastName: 'Reviewer',
      email: undefined,
      anonymous: true,
    };
  }
  return out;
}

module.exports = {
  loadAssignment,
  assertPeerEnabled,
  getSubmittedPool,
  getInstructorPeerReviewBoard,
  listAllocations,
  listForAssessor,
  listReceivedBy,
  questionsForReviewer,
  allocateManual,
  unassign,
  allocateAutomatic,
  onSubmissionCreated,
  addComment,
  saveRubricAssessment,
  loadAllocationForResponse,
  computeCompletion,
  maskAllocationForViewer,
};
