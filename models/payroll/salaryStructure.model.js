const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * Pay for one staff member from a date (monthly amounts in paise), or a reusable template
 * (staffId empty, name set) such as "TGT" or "Peon". A new row with a later effectiveFrom
 * is a raise; older rows are kept for history.
 */
const component = new mongoose.Schema(
  {
    code: { type: String, required: true, uppercase: true, maxlength: 12 },
    name: { type: String, required: true, maxlength: 60 },
    kind: { type: String, enum: ['earning', 'deduction'], default: 'earning' },
    amount: { type: Number, required: true, min: 0 },
    /** Counts towards PF wages (Basic and DA). */
    pfWage: { type: Boolean, default: false },
    /** Counts towards ESI wages (all regular earnings). */
    esiWage: { type: Boolean, default: true },
    /** Cut for unpaid days. Fixed deductions such as a loan instalment are not. */
    prorate: { type: Boolean, default: true },
  },
  { _id: false }
);
const salaryStructureSchema = new mongoose.Schema(
  {
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffRecord', default: null },
    name: { type: String, default: '', maxlength: 80 },
    effectiveFrom: { type: Date, default: null },
    components: { type: [component], default: [] },
    pfMember: { type: Boolean, default: true },
    esiMember: { type: Boolean, default: true },
    ptApplies: { type: Boolean, default: true },
    taxRegime: { type: String, enum: ['new', 'old'], default: 'new' },
    /** Old regime only: yearly deductions the staff member declared (80C, 80D, HRA exemption...). */
    declaredDeductions: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

salaryStructureSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
salaryStructureSchema.index({ rootAccountId: 1, staffId: 1, effectiveFrom: -1 });

module.exports = mongoose.model('SalaryStructure', salaryStructureSchema);
