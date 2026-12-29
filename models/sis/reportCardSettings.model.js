const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** CBSE 9-point scale; schools can change it. */
const CBSE_SCALE = [
  { min: 91, grade: 'A1', point: 10 },
  { min: 81, grade: 'A2', point: 9 },
  { min: 71, grade: 'B1', point: 8 },
  { min: 61, grade: 'B2', point: 7 },
  { min: 51, grade: 'C1', point: 6 },
  { min: 41, grade: 'C2', point: 5 },
  { min: 33, grade: 'D', point: 4 },
  { min: 0, grade: 'E', point: 0 },
];

const CO_SCHOLASTIC_AREAS = ['Work Education', 'Art Education', 'Health & Physical Education', 'Discipline'];
const HPC_DOMAINS = ['Physical development', 'Socio-emotional development', 'Cognitive development', 'Language and literacy', 'Aesthetic and cultural development', 'Positive learning habits'];

const reportCardSettingsSchema = new mongoose.Schema(
  {
    format: { type: String, enum: ['cbse', 'state', 'hpc'], default: 'cbse' },
    scale: { type: [{ _id: false, min: Number, grade: String, point: Number }], default: CBSE_SCALE },
    passPercent: { type: Number, default: 33, min: 0, max: 100 },
    /** Fail in at most this many subjects = compartment / supplementary instead of detained. */
    compartmentSubjects: { type: Number, default: 2, min: 0, max: 5 },
    /** Year end suggests staying back for a failed year only from this class. Indian schools keep younger children moving up (RTE Act). */
    stayBackFrom: { type: Number, default: 9, min: 1, max: 13 },
    coScholasticAreas: { type: [String], default: CO_SCHOLASTIC_AREAS },
    hpcDomains: { type: [String], default: HPC_DOMAINS },
    /** Division cut-offs (%) for state-board style cards. Third division runs from the pass mark. */
    divisions: {
      distinction: { type: Number, default: 75, min: 0, max: 100 },
      first: { type: Number, default: 60, min: 0, max: 100 },
      second: { type: Number, default: 45, min: 0, max: 100 },
    },
    showRank: { type: Boolean, default: false },
    principalName: { type: String, default: '', maxlength: 120 },
    /** Hold report cards from parents while a fee hold is on. */
    respectFeeHold: { type: Boolean, default: true },
  },
  { timestamps: true }
);

reportCardSettingsSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
reportCardSettingsSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('ReportCardSettings', reportCardSettingsSchema);
module.exports.CBSE_SCALE = CBSE_SCALE;
module.exports.CO_SCHOLASTIC_AREAS = CO_SCHOLASTIC_AREAS;
module.exports.HPC_DOMAINS = HPC_DOMAINS;
