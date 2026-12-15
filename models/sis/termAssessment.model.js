const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const HPC_LEVELS = ['beginner', 'progressing', 'proficient', 'advanced'];

/**
 * What the class teacher records for a student each term, beside marks:
 * co-scholastic grades, NEP holistic progress, remarks, and the student's and parent's voice.
 */
const termAssessmentSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, maxlength: 32 },
    term: { type: String, required: true, maxlength: 40 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    coScholastic: { type: Map, of: { type: String, enum: ['A', 'B', 'C'] }, default: {} },
    holistic: { type: Map, of: { type: String, enum: HPC_LEVELS }, default: {} },
    teacherRemarks: { type: String, default: '', maxlength: 1000 },
    strengths: { type: String, default: '', maxlength: 500 },
    interests: { type: String, default: '', maxlength: 500 },
    selfReflection: { type: String, default: '', maxlength: 1000 },
    parentFeedback: { type: String, default: '', maxlength: 1000 },
    heightCm: { type: Number, default: null },
    weightKg: { type: Number, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

termAssessmentSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
termAssessmentSchema.index({ rootAccountId: 1, academicYear: 1, term: 1, studentId: 1 }, { unique: true });

module.exports = mongoose.model('TermAssessment', termAssessmentSchema);
module.exports.HPC_LEVELS = HPC_LEVELS;
