const Course = require('../models/course.model');
const User = require('../models/user.model');
const TranscriptIssueLog = require('../models/transcriptIssueLog.model');
const StudentHold = require('../models/studentHold.model');
const { hashTranscriptPayload } = require('../shared/grading/transcriptHash.cjs');
const gradingPolicySnapshotService = require('./gradingPolicySnapshot.service');
const { getSemesterFromCourse } = require('../utils/semesterUtils');
const { withTenantFilter } = require('../utils/tenantContext');

const OFFICIAL_LIFECYCLE = new Set(['FINALIZED', 'AMENDED']);

/** Published courses this student is on, or was on when they left the school. */
async function transcriptCourseFilter(studentId, rootAccountId) {
  const { coursesLeft } = require('./sis/schoolAccess.service');
  const left = await coursesLeft(studentId);
  return withTenantFilter(
    { $or: [{ students: studentId }, { _id: { $in: left } }], published: true },
    rootAccountId || undefined
  );
}

function semesterMatches(course, term, year) {
  const sem = getSemesterFromCourse(course);
  return sem.term === term && Number(sem.year) === Number(year);
}

/**
 * Build canonical transcript rows from frozen snapshots (per course).
 * Unofficial transcripts also fill live current marks when nothing is finalized yet.
 */
async function buildTranscriptHashPayload(
  studentId,
  term,
  year,
  { rootAccountId, includeLiveGrades = false } = {}
) {
  const courseFilter = await transcriptCourseFilter(studentId, rootAccountId);
  const courses = await Course.find(courseFilter)
    .select('_id title catalog semester createdAt rootAccountId groups gradeScale gradingPeriodSettings')
    .lean();

  const { calculateCourseGradeForStudent } = includeLiveGrades
    ? require('./gradeCalculation.service')
    : {};

  const rows = [];
  for (const course of courses) {
    if (!semesterMatches(course, term, year)) continue;

    const snap = await gradingPolicySnapshotService.findFrozenTranscriptSnapshot(
      studentId,
      course._id,
      term,
      year
    );

    let finalPercent = snap?.finalPercent ?? null;
    let letterGrade = snap?.letterGrade ?? null;
    let gradingPolicyHash = snap?.gradingPolicyHash ?? null;
    let gradingPolicyVersion = snap?.gradingPolicyVersion ?? null;
    let gradingEngineVersion = snap?.gradingEngineVersion ?? null;
    let lifecycleStatus = snap?.lifecycleStatus ?? null;
    let gradeSource = snap ? 'frozen' : null;

    if (
      includeLiveGrades &&
      calculateCourseGradeForStudent &&
      (finalPercent == null || !letterGrade || !OFFICIAL_LIFECYCLE.has(lifecycleStatus || ''))
    ) {
      try {
        const live = await calculateCourseGradeForStudent(studentId, course, null, null, null, {
          ignoreFinalizedGuard: true,
          summaryOnly: true,
        });
        if (live) {
          const livePercent = live.totalPercent ?? live.currentPercent ?? null;
          const liveLetter = live.finalLetterGrade || live.letterGrade || null;
          // Empty gradebooks often surface as 0% / F — treat that as "no mark yet" for unofficial.
          const emptyLive =
            !live.fromFrozenSnapshot &&
            (livePercent == null || Number(livePercent) === 0) &&
            (!liveLetter || liveLetter === 'F');
          if (!emptyLive) {
            // Only finalised rows are official; otherwise the latest marks win.
            if (livePercent != null) finalPercent = livePercent;
            if (liveLetter) letterGrade = liveLetter;
            if (!gradingPolicyHash) gradingPolicyHash = live.policyHash || null;
            if (!gradingPolicyVersion) gradingPolicyVersion = live.policyVersion || null;
            if (!gradingEngineVersion) gradingEngineVersion = live.gradingEngineVersion || null;
            if (!lifecycleStatus) lifecycleStatus = live.lifecycleStatus || 'CURRENT';
            gradeSource = snap ? 'frozen+live' : 'live';
          }
        }
      } catch {
        /* keep snapshot / empty row */
      }
    }

    rows.push({
      courseId: String(course._id),
      courseCode: course.catalog?.courseCode || '',
      title: course.title || '',
      creditHours: course.catalog?.creditHours ?? course.catalog?.credits ?? null,
      finalPercent,
      letterGrade,
      gradingPolicyHash,
      gradingPolicyVersion,
      gradingEngineVersion,
      lifecycleStatus,
      gradeSource,
    });
  }

  rows.sort((a, b) => a.courseId.localeCompare(b.courseId));

  return {
    studentId: String(studentId),
    term,
    year: Number(year),
    courses: rows,
  };
}

/** Distinct term/year pairs for published courses this student is on. */
async function listStudentCourseTerms(studentId, { rootAccountId } = {}) {
  const courseFilter = await transcriptCourseFilter(studentId, rootAccountId);
  const courses = await Course.find(courseFilter).select('semester createdAt').lean();
  const byKey = new Map();
  for (const course of courses) {
    const sem = getSemesterFromCourse(course);
    const key = `${sem.term}|${sem.year}`;
    if (!byKey.has(key)) byKey.set(key, { term: sem.term, year: Number(sem.year) });
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    return String(a.term).localeCompare(String(b.term));
  });
}

/**
 * Transcripts need at least one course for the term.
 * Official ones may only include FINALIZED/AMENDED frozen rows; unofficial can use current snapshots.
 */
function assertOfficialEligible(payload, { availableTerms, requireFinalized = true } = {}) {
  if (!payload?.courses?.length) {
    const hint =
      availableTerms?.length > 0
        ? ` Available terms for this student: ${availableTerms.map((t) => `${t.term} ${t.year}`).join(', ')}.`
        : '';
    const err = new Error(`No courses found for this student/term to issue a transcript.${hint}`);
    err.statusCode = 400;
    err.code = 'NO_COURSES';
    err.availableTerms = availableTerms || [];
    throw err;
  }

  if (!requireFinalized) return;

  const ineligible = payload.courses.filter(
    (c) => !c.lifecycleStatus || !OFFICIAL_LIFECYCLE.has(c.lifecycleStatus)
  );
  if (ineligible.length) {
    const err = new Error(
      `Official transcript requires FINALIZED/AMENDED grades. Ineligible courses: ${ineligible
        .map((c) => `${c.courseCode || c.courseId}(${c.lifecycleStatus || 'NONE'})`)
        .join(', ')}. Choose Unofficial to issue without finalized grades.`
    );
    err.statusCode = 400;
    err.code = 'NOT_FINALIZED';
    err.ineligible = ineligible.map((c) => ({
      courseId: c.courseId,
      lifecycleStatus: c.lifecycleStatus,
    }));
    throw err;
  }
}

function publicVerifyBaseUrl() {
  const base = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').replace(/\/$/, '');
  if (base) return `${base}/api/public/transcript/verify`;
  return '/api/public/transcript/verify';
}

async function issueOfficialTranscript({
  studentId,
  term,
  year,
  issuedBy,
  notes,
  ip,
  templateId,
  requestId,
  /** @deprecated use `type: 'unofficial'` instead */
  skipOfficialGuard = false,
  type = 'official',
}) {
  const student = await User.findById(studentId)
    .select('rootAccountId accountId firstName lastName email studentProfile')
    .lean();
  if (!student) {
    const err = new Error('Student not found');
    err.statusCode = 404;
    throw err;
  }

  const rootAccountId = student.rootAccountId;
  if (rootAccountId) {
    const hold = await StudentHold.hasBlockingHold(rootAccountId, studentId, {
      transcript: true,
    });
    if (hold) {
      const err = new Error(`Transcript hold: ${hold.reason}`);
      err.statusCode = 403;
      err.code = 'HOLD_BLOCKS_TRANSCRIPT';
      err.hold = hold;
      throw err;
    }
  }

  const kind = skipOfficialGuard ? 'unofficial' : type === 'unofficial' ? 'unofficial' : 'official';
  const payload = await buildTranscriptHashPayload(studentId, term, year, {
    rootAccountId,
    includeLiveGrades: kind === 'unofficial',
  });
  const availableTerms =
    payload.courses?.length > 0 ? undefined : await listStudentCourseTerms(studentId, { rootAccountId });
  assertOfficialEligible(payload, {
    availableTerms,
    requireFinalized: kind === 'official',
  });

  // Hash payload stays stable: only fields used historically for hashing
  const hashPayload = {
    studentId: payload.studentId,
    term: payload.term,
    year: payload.year,
    courses: payload.courses.map((c) => ({
      courseId: c.courseId,
      finalPercent: c.finalPercent,
      letterGrade: c.letterGrade,
      gradingPolicyHash: c.gradingPolicyHash,
      gradingPolicyVersion: c.gradingPolicyVersion,
      gradingEngineVersion: c.gradingEngineVersion,
      lifecycleStatus: c.lifecycleStatus,
    })),
  };
  const transcriptHash = hashTranscriptPayload(hashPayload);
  const verifyUrl = `${publicVerifyBaseUrl()}/${transcriptHash}`;

  const log = await TranscriptIssueLog.create({
    student: studentId,
    term,
    year: Number(year),
    issuedBy: issuedBy._id || issuedBy,
    transcriptHash,
    courseCount: payload.courses.length,
    payloadSummary: payload,
    notes: notes ? String(notes).trim() : undefined,
    ip,
    rootAccountId: rootAccountId || undefined,
    accountId: student.accountId || rootAccountId || undefined,
    templateId: templateId || undefined,
    requestId: requestId || undefined,
    verifyUrl,
  });

  try {
    const institutionalNotification = require('./institutionalNotification.service');
    await institutionalNotification.notifyUser(studentId, 'transcript_ready', {
      message: `Your ${kind} transcript for ${term} ${year} is ready.`,
      link: `/reports/transcript?term=${encodeURIComponent(term)}&year=${year}`,
      metadata: { transcriptHash, verifyUrl, term, year: Number(year), type: kind },
    });
  } catch {
    /* non-blocking */
  }

  return { log: log.toObject(), transcriptHash, payload, verifyUrl, student, type: kind };
}

async function listIssuanceHistory(studentId, term, year, { limit = 20, rootAccountId } = {}) {
  const filter = withTenantFilter(
    {
      student: studentId,
      term,
      year: Number(year),
    },
    rootAccountId || undefined
  );
  return TranscriptIssueLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('issuedBy', 'firstName lastName email role')
    .lean();
}

async function verifyByHash(transcriptHash) {
  const hash = String(transcriptHash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    const err = new Error('Invalid transcript hash');
    err.statusCode = 400;
    throw err;
  }

  const log = await TranscriptIssueLog.findOne({ transcriptHash: hash })
    .populate('student', 'firstName lastName email studentProfile.admissionNumber')
    .populate('issuedBy', 'firstName lastName role')
    .lean();

  if (!log) {
    const err = new Error('Transcript not found');
    err.statusCode = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  return {
    valid: true,
    transcriptHash: log.transcriptHash,
    term: log.term,
    year: log.year,
    courseCount: log.courseCount,
    issuedAt: log.createdAt,
    student: log.student
      ? {
          firstName: log.student.firstName,
          lastName: log.student.lastName,
          admissionNumber: log.student.studentProfile?.admissionNumber || null,
        }
      : null,
    issuedBy: log.issuedBy
      ? {
          firstName: log.issuedBy.firstName,
          lastName: log.issuedBy.lastName,
          role: log.issuedBy.role,
        }
      : null,
    courses: (log.payloadSummary?.courses || []).map((c) => ({
      courseId: c.courseId,
      courseCode: c.courseCode || null,
      title: c.title || null,
      letterGrade: c.letterGrade,
      finalPercent: c.finalPercent,
      lifecycleStatus: c.lifecycleStatus,
    })),
  };
}

module.exports = {
  OFFICIAL_LIFECYCLE,
  buildTranscriptHashPayload,
  listStudentCourseTerms,
  assertOfficialEligible,
  issueOfficialTranscript,
  listIssuanceHistory,
  verifyByHash,
  publicVerifyBaseUrl,
};
