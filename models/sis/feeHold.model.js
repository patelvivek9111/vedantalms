const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** The school admin's manual decision on a student's unpaid-fee hold (the latest one counts). */
const feeHoldSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    action: { type: String, enum: ['hold', 'release'], required: true },
    reason: { type: String, default: '', maxlength: 500 },
    /** A release can be temporary. */
    until: { type: Date, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

feeHoldSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeHoldSchema.index({ rootAccountId: 1, studentId: 1, createdAt: -1 });

module.exports = mongoose.model('FeeHold', feeHoldSchema);
