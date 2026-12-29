/** Course prerequisites: what a course needs, and what a student still lacks. */
const mongoose = require('mongoose');
const Course = require('../../models/course.model');
const Enrollment = require('../../models/enrollment.model');

const codeOf = (value) => String(value || '').trim().toUpperCase();

/** The office's offering decides; otherwise the codes typed on the course itself. */
function prerequisitesOf(course, offering) {
  const rows = offering?.prerequisites?.length
    ? offering.prerequisites
    : (course.catalog?.prerequisites || []).map((courseCode) => ({ courseCode }));
  return rows.map((p) => ({ courseCode: codeOf(p.courseCode), minGrade: codeOf(p.minGrade) })).filter((p) => p.courseCode);
}

/** Course code -> ids of the student's courses with that code, current or completed. */
async function completedCourseIds(studentId, rootAccountId) {
  const student = new mongoose.Types.ObjectId(String(studentId));
  const records = await Enrollment.find({ rootAccountId, studentId: student, status: { $in: ['active', 'completed'] } })
    .select('lmsCourseId')
    .lean();
  // Older rosters may have no enrollment record, so the course's own list counts too.
  const courses = await Course.find({
    rootAccountId,
    $or: [{ _id: { $in: records.map((r) => r.lmsCourseId) } }, { students: student }],
  })
    .select('catalog.courseCode')
    .lean();
  const byCode = new Map();
  for (const course of courses) {
    const code = codeOf(course.catalog?.courseCode);
    if (code) byCode.set(code, [...(byCode.get(code) || []), course._id]);
  }
  return byCode;
}

async function unmetPrerequisites(prerequisites, completed, studentId) {
  const missing = prerequisites.map((p) => p.courseCode).filter((code) => !completed.has(code));
  const belowMinGrade = [];
  for (const { courseCode, minGrade } of prerequisites) {
    if (!minGrade || !completed.has(courseCode)) continue;
    const StudentCourseGradeSnapshot = require('../../models/studentCourseGradeSnapshot.model');
    const { getGradePoints } = require('./transcriptGpa.service');
    // eslint-disable-next-line no-await-in-loop
    const grades = await StudentCourseGradeSnapshot.find({
      student: studentId,
      course: { $in: completed.get(courseCode) },
      lifecycleStatus: { $in: ['FINALIZED', 'AMENDED', 'POSTED'] },
    })
      .select('letterGrade')
      .lean();
    const best = grades.map((g) => g.letterGrade).sort((a, b) => getGradePoints(b) - getGradePoints(a))[0];
    if (!best || getGradePoints(best) < getGradePoints(minGrade)) {
      belowMinGrade.push({ courseCode, minGrade, earned: best || null });
    }
  }
  return { missing, belowMinGrade };
}

/** For students: "Take BIO101 first" */
function prerequisiteMessage({ missing, belowMinGrade }) {
  return [
    missing.length ? `Take ${missing.join(', ')} first` : '',
    ...belowMinGrade.map((b) => `You need ${b.minGrade} or better in ${b.courseCode}`),
  ]
    .filter(Boolean)
    .join('. ');
}

module.exports = { prerequisitesOf, completedCourseIds, unmetPrerequisites, prerequisiteMessage };
