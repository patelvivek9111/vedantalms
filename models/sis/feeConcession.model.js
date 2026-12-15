const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const CONCESSION_TYPES = ['scholarship', 'sibling', 'staff_ward', 'rte', 'merit', 'need_based', 'sports', 'other'];

/** A reduction for one student for a year: a percent or a fixed amount (paise), on some heads or all. */
const feeConcessionSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    academicYear: { type: String, required: true, trim: true, maxlength: 32 },
    type: { type: String, enum: CONCESSION_TYPES, required: true },
    mode: { type: String, enum: ['percent', 'amount'], required: true },
    value: { type: Number, required: true, min: 0 },
    /** Empty = every head. */
    feeHeadIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead' }],
    reason: { type: String, default: '', trim: true, maxlength: 500 },
    active: { type: Boolean, default: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

feeConcessionSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeConcessionSchema.index({ rootAccountId: 1, studentId: 1, academicYear: 1 });

module.exports = mongoose.model('FeeConcession', feeConcessionSchema);
module.exports.CONCESSION_TYPES = CONCESSION_TYPES;
