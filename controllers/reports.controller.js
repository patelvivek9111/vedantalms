const Course = require('../models/course.model');
const { resolveAssignmentGrade, buildGradesMapForStudent } = require('../utils/gradeCalculation');
const Module = require('../models/module.model');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Thread = require('../models/thread.model');
const { calculateCourseGradeForStudent } = require('../services/gradeCalculation.service');
const discussionReplyService = require('../services/discussionReply.service');
const {
  getSemesterFromCourse,
  isValidTerm,
  compareSemesters,
  formatCourseTranscriptLabel,
} = require('../utils/semesterUtils');

/** One of the usual terms, or a term that the college named itself and this student has a course in. */
const isStudentTerm = async (studentId, term) =>
  isValidTerm(term) || (typeof term === 'string' && Boolean(await Course.exists({ students: studentId, 'semester.term': term })));

// GET /api/reports/semesters
exports.getAvailableSemesters = async (req, res) => {
  try {
    const studentId = req.user._id;
    const courses = await Course.find({ students: studentId }).select(
      'semester createdAt academicYearLabel scheduleType'
    );

    const semesterMap = new Map();
    courses.forEach((course) => {
      const semester = getSemesterFromCourse(course);
      const key = `${semester.term}::${semester.year}`;
      semesterMap.set(key, {
        term: semester.term,
        year: semester.year,
        // A college names its own terms, and two of them share one academic year.
        label: isValidTerm(semester.term) ? course.academicYearLabel || `${semester.term} ${semester.year}` : semester.term,
      });
    });

    const semesters = Array.from(semesterMap.values()).sort(compareSemesters);

    res.json({ success: true, data: semesters });
  } catch (error) {
    console.error('Error fetching semesters:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch semesters', error: error.message });
  }
};

// GET /api/reports/transcript
// Get student transcript for a specific semester
exports.getStudentTranscript = async (req, res) => {
  try {
    const studentId = req.user._id;
    const { term, year } = req.query;

    if (!term || !year) {
      return res.status(400).json({
        success: false,
        message: 'Term and year are required'
      });
    }

    if (!(await isStudentTerm(studentId, term))) {
      return res.status(400).json({ success: false, message: 'Invalid term' });
    }

    // Validate year
    const yearNum = parseInt(year);
    if (isNaN(yearNum) || yearNum < 2000 || yearNum > 2100) {
      return res.status(400).json({
        success: false,
        message: 'Invalid year. Must be a number between 2000 and 2100'
      });
    }

    const ferpaAudit = require('../services/ferpaAudit.service');
    await ferpaAudit.recordTranscriptAccess(req, {
      studentId,
      term,
      year: yearNum,
      mode: req.query.download === 'true' ? 'download' : 'view',
    }).catch(() => {});

    // Helper function to get semester with defaults
    const getSemesterWithDefaults = (course) => getSemesterFromCourse(course);

    // Find all courses for this student (we'll filter by semester after fetching)
    const allCourses = await Course.find({
      students: studentId,
      published: true
    })
      .populate('instructor', 'firstName lastName')
      .select('title catalog gradeScale groups semester createdAt scheduleType academicYearLabel');

    // Filter courses by semester (including those with default semester)
    const courses = allCourses.filter(course => {
      const courseSemester = getSemesterWithDefaults(course);
      return courseSemester.term === term && courseSemester.year === yearNum;
    });

    const courseGrades = await Promise.all(courses.map(async (course) => {
      const GroupSet = require('../models/GroupSet');
      const { loadGroupSubmissionsForStudent } = require('../services/gradeCalculationInputs.service');
      const ownWork = async () => {
        const modules = await Module.find({ course: course._id }).select('_id').lean();
        const assignments = await Assignment.find({ module: { $in: modules.map((m) => m._id) } });
        const regularSubmissions = await Submission.find({
          assignment: { $in: assignments.map((a) => a._id) },
          student: studentId,
        });
        return { assignments, regularSubmissions };
      };
      const groupWork = async () => {
        const groupSets = await GroupSet.find({ course: course._id }).select('_id').lean();
        const groupAssignments = groupSets.length
          ? await Assignment.find({
              isGroupAssignment: true,
              groupSet: { $in: groupSets.map((gs) => gs._id) },
            }).lean()
          : [];
        // Batch group membership + group submissions (2 queries instead of 2×N).
        const groupSubmissions = await loadGroupSubmissionsForStudent(groupAssignments, studentId);
        return { groupAssignments, groupSubmissions };
      };
      const discussionWork = async () => {
        const threads = await Thread.find({ course: course._id, isGraded: true, deletedAt: null });
        const repliedThreadIds = await discussionReplyService.batchThreadIdsRepliedByUser(
          threads.map((t) => t._id),
          studentId
        );
        return { threads, repliedThreadIds };
      };
      const [
        { assignments, regularSubmissions },
        { groupAssignments, groupSubmissions },
        { threads, repliedThreadIds },
      ] = await Promise.all([ownWork(), groupWork(), discussionWork()]);

      // Combine all submissions
      const allSubmissions = [...regularSubmissions, ...groupSubmissions];
      const submissionMap = {};
      allSubmissions.forEach(sub => {
        submissionMap[sub.assignment.toString()] = sub;
      });

      const discussionAssignments = [];
      for (const thread of threads) {
        const studentGradeObj = thread.studentGrades.find(g => g.student.toString() === studentId.toString());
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
          hasSubmitted
        });
      }

      // Combine all assignments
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
          grade: resolveAssignmentGrade({ submission: submissionMap[a._id.toString()] || null })
        })),
        ...groupAssignments.map(a => {
          const submission = submissionMap[a._id.toString()];
          const grade = submission
            ? resolveAssignmentGrade({
                submission: { ...submission, _memberStudentId: studentId }
              })
            : null;
          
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
            grade: grade
          };
        }),
        ...discussionAssignments
      ];

      const sid = studentId.toString();
      const grades = {};
      buildGradesMapForStudent(grades, sid, allAssignments);

      const gradeResult = await calculateCourseGradeForStudent(
        sid,
        course,
        allAssignments,
        grades,
        submissionMap,
        {
          useFrozenTranscriptSnapshot: true,
          term,
          year: yearNum,
        }
      );
      const { totalPercent, letterGrade } = gradeResult;

      const courseCode = course.catalog?.subject || course.title.split(' ')[0] || 'N/A';
      // Default credit hours: respect explicit 0 (K-12); full-year courses default to 0
      const creditHours =
        course.catalog?.creditHours != null
          ? course.catalog.creditHours
          : course.scheduleType === 'full_year'
            ? 0
            : 3;

      return {
        courseId: course._id.toString(),
        courseTitle: course.title,
        courseCode: courseCode,
        creditHours: creditHours,
        finalGrade: totalPercent,
        letterGrade: letterGrade,
        semester: course.semester || { term, year: parseInt(year) },
        academicYearLabel: course.academicYearLabel || null,
        scheduleType: course.scheduleType || 'single_term',
        periodLabel: formatCourseTranscriptLabel(course),
        gradingPeriodBreakdown: gradeResult.gradingPeriodBreakdown || [],
        catalogStartDate: course.catalog?.startDate || null,
        catalogEndDate: course.catalog?.endDate || null,
        gradingPolicyVersion: gradeResult.policyVersion,
        gradingPolicyHash: gradeResult.policyHash,
        gradingEngineVersion: gradeResult.gradingEngineVersion,
        lifecycleStatus: gradeResult.lifecycleStatus,
        fromFrozenSnapshot: !!gradeResult.fromFrozenSnapshot,
      };
    }));

    const payload = {
      studentId: String(studentId),
      term,
      year: yearNum,
      courses: courseGrades
        .map((c) => ({
          courseId: c.courseId,
          finalPercent: c.finalGrade,
          letterGrade: c.letterGrade,
          gradingPolicyHash: c.gradingPolicyHash,
          gradingPolicyVersion: c.gradingPolicyVersion,
          gradingEngineVersion: c.gradingEngineVersion,
          lifecycleStatus: c.lifecycleStatus,
        }))
        .sort((a, b) => a.courseId.localeCompare(b.courseId)),
    };
    const { hashTranscriptPayload } = require('../shared/grading/transcriptHash.cjs');
    const transcriptHash = hashTranscriptPayload(payload);

    res.json({
      success: true,
      data: {
        courses: courseGrades,
        totalCredits: courseGrades.reduce((sum, course) => sum + (course.creditHours || 0), 0),
        transcriptHash,
      },
    });
  } catch (error) {
    console.error('Error fetching transcript:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transcript',
      error: error.message
    });
  }
};

/** GET /api/reports/report-card — student progress report (Excel) with period columns */
exports.getStudentReportCard = async (req, res) => {
  try {
    const studentId = req.user._id;
    const { term, year } = req.query;
    if (!term || !year) {
      return res.status(400).json({ success: false, message: 'Term and year are required' });
    }
    if (!(await isStudentTerm(studentId, term))) {
      return res.status(400).json({ success: false, message: 'Invalid term' });
    }
    const yearNum = parseInt(year, 10);
    if (Number.isNaN(yearNum)) {
      return res.status(400).json({ success: false, message: 'Invalid year' });
    }

    const ferpaAudit = require('../services/ferpaAudit.service');
    await ferpaAudit.recordTranscriptAccess(req, {
      studentId,
      term,
      year: yearNum,
      mode: 'report_card_download',
    }).catch(() => {});

    const { buildStudentReportCardWorkbook } = require('../services/reportCardExport.service');
    const buffer = await buildStudentReportCardWorkbook(studentId, term, yearNum);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="report-card-${term.replace(/[^\w -]+/g, '')}-${yearNum}.xlsx"`
    );
    res.send(Buffer.from(buffer));
  } catch (error) {
    console.error('Error generating report card:', error);
    res.status(500).json({ success: false, message: 'Failed to generate report card' });
  }
};

/** POST /api/reports/transcript/issue — registrar official issuance log */
exports.issueStudentTranscript = async (req, res) => {
  try {
    const { studentId, term, year, notes } = req.body;
    if (!studentId || !term || !year) {
      return res.status(400).json({
        success: false,
        message: 'studentId, term, and year are required',
      });
    }

    const transcriptIssuanceService = require('../services/transcriptIssuance.service');
    const result = await transcriptIssuanceService.issueOfficialTranscript({
      studentId,
      term,
      year: Number(year),
      issuedBy: req.user,
      notes,
      ip: req.ip,
    });

    res.status(201).json({
      success: true,
      data: {
        issueLog: result.log,
        transcriptHash: result.transcriptHash,
        verifyUrl: result.verifyUrl,
        courseCount: result.payload.courses.length,
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to issue transcript',
    });
  }
};

/** GET /api/reports/transcript/issue-history/:studentId */
exports.getTranscriptIssuanceHistory = async (req, res) => {
  try {
    const { term, year } = req.query;
    if (!term || !year) {
      return res.status(400).json({
        success: false,
        message: 'term and year query params are required',
      });
    }

    const transcriptIssuanceService = require('../services/transcriptIssuance.service');
    const history = await transcriptIssuanceService.listIssuanceHistory(
      req.params.studentId,
      term,
      Number(year)
    );

    res.json({ success: true, data: history });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
