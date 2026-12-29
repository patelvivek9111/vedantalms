const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** What was decided for a college student at the end of one term, and the results it was based on. Kept as semester history. */
const semesterMoveSchema = new mongoose.Schema(
  {
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
    fromSemester: { type: Number, required: true, min: 1, max: 12 },
    toSemester: { type: Number, required: true, min: 1, max: 12 },
    result: { type: String, enum: ['moved', 'stayed', 'completed'], required: true },
    sgpa: { type: Number, default: null },
    cgpa: { type: Number, default: null },
    creditsEarned: { type: Number, default: 0 },
    /** Course codes still failed when the decision was made. */
    backlogs: { type: [String], default: [] },
    /** Why staff went past a rule, when they did. */
    reason: { type: String, default: '', trim: true, maxlength: 300 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

semesterMoveSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
semesterMoveSchema.index({ rootAccountId: 1, termId: 1, studentId: 1 }, { unique: true });
semesterMoveSchema.index({ rootAccountId: 1, studentId: 1 });

module.exports = mongoose.model('SemesterMove', semesterMoveSchema);
