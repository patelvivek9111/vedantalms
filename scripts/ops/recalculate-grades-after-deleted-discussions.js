#!/usr/bin/env node
/**
 * Course totals saved for the dashboard used to include graded discussions that had been deleted.
 * This finds those courses and lists each saved total that is wrong. It only lists them, unless
 * run with --apply, which saves the correct totals and class averages.
 *
 * Transcript grades that are already fixed for a term are listed but never changed here: the
 * school corrects those with a grade amendment, which keeps the reason on record.
 *
 *   node scripts/ops/recalculate-grades-after-deleted-discussions.js [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');

const differs = (a, b) => (a == null || b == null ? (a ?? null) !== (b ?? null) : Math.abs(a - b) > 0.005);

async function run({ apply = false } = {}) {
  const Thread = require('../../models/thread.model');
  const Course = require('../../models/course.model');
  const CourseEnrollmentGrade = require('../../models/courseEnrollmentGrade.model');
  const StudentCourseGradeSnapshot = require('../../models/studentCourseGradeSnapshot.model');
  const { computeStudentCourseGrade } = require('../../services/gradeCalculation.service');
  const { loadCourseGradeAssignments } = require('../../services/gradeCalculationInputs.service');
  const { recomputeEntireCourse } = require('../../services/dashboardGradeSummary.service');

  const result = { courses: 0, savedTotals: 0, transcriptGrades: 0 };
  const courseIds = await Thread.distinct('course', { isGraded: true, deletedAt: { $ne: null } });
  for (const courseId of courseIds) {
    const course = await Course.findById(courseId).lean();
    if (!course) continue;
    const assignments = await loadCourseGradeAssignments(courseId);
    const policyCache = new Map();
    const correct = async (studentId) => {
      const r = await computeStudentCourseGrade(course, String(studentId), {
        audience: 'student',
        assignments,
        policyCache,
        summaryOnly: true,
      });
      return r.nothingCounts ? null : r.currentPercent;
    };

    const enrolled = new Set((course.students || []).map(String));
    const saved = await CourseEnrollmentGrade.find({ course: courseId }).lean();
    let wrong = 0;
    for (const row of saved.filter((r) => enrolled.has(String(r.student)))) {
      const now = await correct(row.student);
      if (!differs(row.currentPercent, now)) continue;
      wrong += 1;
      console.log(`  student ${row.student}: saved ${row.currentPercent}, correct ${now}`);
    }

    const frozen = await StudentCourseGradeSnapshot.find({ course: courseId, isCurrent: true }).lean();
    for (const row of frozen) {
      const now = await correct(row.student);
      if (!differs(row.finalPercent, now)) continue;
      result.transcriptGrades += 1;
      console.log(`  student ${row.student}: transcript ${row.term} ${row.year} ${row.finalPercent}, now ${now} (not changed here)`);
    }

    console.log(`Course ${courseId} "${course.title}": ${wrong} saved total(s) wrong`);
    if (!wrong) continue;
    result.courses += 1;
    result.savedTotals += wrong;
    if (apply) await recomputeEntireCourse(courseId);
  }
  console.log(
    `${result.savedTotals} saved total(s) in ${result.courses} course(s)` +
      `${apply ? ' corrected' : ' to correct. Nothing changed; add --apply to do it'}. ` +
      `${result.transcriptGrades} transcript grade(s) for the school to check.`
  );
  return result;
}

if (require.main === module) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => run({ apply: process.argv.includes('--apply') }))
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { run };
