const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One month's payroll. Draft until the school admin locks it; then paid. */
const payrollRunSchema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    status: { type: String, enum: ['draft', 'locked', 'paid'], default: 'draft' },
    totals: { gross: Number, deductions: Number, net: Number, employerPf: Number, employerEsi: Number, tds: Number, pt: Number, count: Number },
    lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    lockedAt: { type: Date, default: null },
    paidOn: { type: Date, default: null },
    paymentRef: { type: String, default: '', maxlength: 120 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

payrollRunSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
payrollRunSchema.index({ rootAccountId: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('PayrollRun', payrollRunSchema);
