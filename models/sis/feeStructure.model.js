const mongoose = require('mongoose');
const { academicYearField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const lineSchema = new mongoose.Schema(
  {
    feeHeadId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const instalmentSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },
    dueDate: { type: Date, required: true },
    lines: { type: [lineSchema], default: [] },
  },
  { _id: true }
);

/** What a class pays in a year, split into instalments. Amounts in paise. */
const feeStructureSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    academicYear: { type: String, required: true, trim: true, maxlength: 32, validate: academicYearField },
    classLevels: { type: [String], default: [] },
    /** Optional: only new admissions (e.g. admission fee) or everyone. */
    appliesTo: { type: String, enum: ['all', 'new_admissions'], default: 'all' },
    instalments: { type: [instalmentSchema], default: [] },
    lateFee: {
      mode: { type: String, enum: ['none', 'flat', 'per_day'], default: 'none' },
      amount: { type: Number, default: 0, min: 0 },
      graceDays: { type: Number, default: 0, min: 0, max: 365 },
      cap: { type: Number, default: 0, min: 0 },
    },
    status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

feeStructureSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeStructureSchema.index({ rootAccountId: 1, academicYear: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('FeeStructure', feeStructureSchema);
