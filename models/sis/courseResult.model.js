const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * One attempt at one course: internal and external marks, moderation, grade and credits.
 * Only the latest attempt (isLatest) counts towards SGPA, CGPA and the degree audit.
 */
const courseResultSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'UniExam', required: true },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    semester: { type: Number, default: 0 },
    courseCode: { type: String, required: true },
    title: { type: String, default: '' },
    credits: { type: Number, default: 0 },
    category: { type: String, default: '' },
    internal: { type: Number, default: null },
    internalMax: { type: Number, default: 30 },
    external: { type: Number, default: null },
    externalMax: { type: Number, default: 70 },
    absent: { type: Boolean, default: false },
    moderation: { type: Number, default: 0 },
    total: { type: Number, default: null },
    percent: { type: Number, default: null },
    grade: { type: String, default: '' },
    gradePoint: { type: Number, default: null },
    passed: { type: Boolean, default: null },
    attempt: { type: Number, default: 1 },
    isLatest: { type: Boolean, default: true },
    published: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    abcUploadedAt: { type: Date, default: null },
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

courseResultSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
courseResultSchema.index({ rootAccountId: 1, examId: 1, courseCode: 1, studentId: 1 }, { unique: true });
courseResultSchema.index({ rootAccountId: 1, studentId: 1, courseCode: 1, isLatest: 1 });

module.exports = mongoose.model('CourseResult', courseResultSchema);
