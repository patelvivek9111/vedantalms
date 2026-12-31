#!/usr/bin/env node
/**
 * Lists finalised transcript grades that do not match the student's marks. Two faults could cause
 * this: opening a transcript used to lock that day's grade, and deleted discussions used to count.
 * A grading policy change after finalising also shows up here, and is not a fault.
 *
 * It changes nothing. The school corrects a grade with a grade amendment, which records the reason.
 *
 *   node scripts/ops/list-transcript-grades-to-check.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  const Course = require('../../models/course.model');
  const CourseGradeLifecycle = require('../../models/courseGradeLifecycle.model');
  const { findCurrentSnapshotsForCourse } = require('../../services/gradingPolicySnapshot.service');
  const { computeStudentRecomputeRow } = require('../../services/transcriptRecompute.service');

  let count = 0;
  const finalised = await CourseGradeLifecycle.find({ status: { $in: ['FINALIZED', 'AMENDED'] } }).lean();
  for (const { course: courseId, term, year } of finalised) {
    const course = await Course.findById(courseId).lean();
    if (!course) continue;
    for (const { student } of await findCurrentSnapshotsForCourse(courseId, term, year)) {
      const r = await computeStudentRecomputeRow(course, student, term, year);
      if (Math.abs(r.oldPercent - r.newPercent) <= 0.005 && r.oldLetter === r.newLetter) continue;
      count += 1;
      console.log(
        `Course ${courseId} "${course.title}" ${term} ${year}, student ${student}: ` +
          `transcript ${r.oldPercent} ${r.oldLetter}, marks give ${r.newPercent} ${r.newLetter}`
      );
    }
  }
  console.log(`${count} transcript grade(s) to check. Nothing changed.`);
  return count;
}

if (require.main === module) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(run)
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { run };
