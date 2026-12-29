const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** UGC 10-point grading (CCFUP / CBCS). Schools can change it. */
const UGC_SCALE = [
  { min: 90, grade: 'O', point: 10 },
  { min: 80, grade: 'A+', point: 9 },
  { min: 70, grade: 'A', point: 8 },
  { min: 60, grade: 'B+', point: 7 },
  { min: 50, grade: 'B', point: 6 },
  { min: 45, grade: 'C', point: 5 },
  { min: 40, grade: 'P', point: 4 },
  { min: 0, grade: 'F', point: 0 },
];

/** NEP exits: certificate, diploma, degree, honours (UGC Curriculum and Credit Framework). */
const NEP_EXITS = [
  { afterSemester: 2, credits: 40, award: 'UG Certificate' },
  { afterSemester: 4, credits: 80, award: 'UG Diploma' },
  { afterSemester: 6, credits: 120, award: 'Bachelor’s degree' },
  { afterSemester: 8, credits: 160, award: 'Bachelor’s degree (Honours / Research)' },
];

/**
 * How a programme is put together: credits needed by course type, elective pools,
 * credit limits a semester, exits, pass marks and the grading scale. One per programme.
 */
const programStructureSchema = new mongoose.Schema(
  {
    programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
    framework: { type: String, enum: ['nep', 'cbcs', 'other'], default: 'nep' },
    semesters: { type: Number, default: 8, min: 1, max: 12 },
    /** Credits a student may register for in one semester. */
    minCreditsPerSemester: { type: Number, default: 16, min: 0 },
    maxCreditsPerSemester: { type: Number, default: 28, min: 0 },
    /** Credits needed for the programme, by course type (e.g. major 80, minor 32 …). */
    requirements: { type: [{ _id: false, category: String, minCredits: Number }], default: [] },
    /** Elective pools: pick between minPick and maxPick courses from the list. */
    pools: {
      type: [
        {
          name: { type: String, required: true, trim: true, maxlength: 120 },
          semester: { type: Number, default: 0 },
          category: { type: String, default: '' },
          courseCodes: { type: [String], default: [] },
          minPick: { type: Number, default: 1, min: 0 },
          maxPick: { type: Number, default: 1, min: 0 },
        },
      ],
      default: [],
    },
    /** Courses every student takes in a semester. */
    compulsory: { type: [{ _id: false, semester: Number, courseCode: String }], default: [] },
    exits: { type: [{ _id: false, afterSemester: Number, credits: Number, award: String }], default: NEP_EXITS },
    passInternalPercent: { type: Number, default: 40, min: 0, max: 100 },
    passExternalPercent: { type: Number, default: 40, min: 0, max: 100 },
    passTotalPercent: { type: Number, default: 40, min: 0, max: 100 },
    /** Most failed courses a student may carry into the next semester; empty means any number. */
    maxBacklogsToMoveUp: { type: Number, default: null, min: 0, max: 60 },
    /** Highest grade on a re-exam (supplementary) result; empty means no cap. */
    reexamGradeCap: { type: String, default: '' },
    scale: { type: [{ _id: false, min: Number, grade: String, point: Number }], default: UGC_SCALE },
  },
  { timestamps: true }
);

programStructureSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
programStructureSchema.index({ rootAccountId: 1, programId: 1 }, { unique: true });

module.exports = mongoose.model('ProgramStructure', programStructureSchema);
module.exports.UGC_SCALE = UGC_SCALE;
module.exports.NEP_EXITS = NEP_EXITS;
