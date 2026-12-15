const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const line = new mongoose.Schema({ code: String, name: String, full: { type: Number, default: 0 }, amount: { type: Number, default: 0 } }, { _id: false });
/** One staff member's pay for one month, worked out from their structure, days and the statutory rules. */
const payslipSchema = new mongoose.Schema(
  {
    runId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffRecord', required: true },
    month: { type: String, required: true },
    staff: { employeeCode: String, name: String, designation: String, department: String, pan: String, uan: String, esiNumber: String, bankAccount: String, ifsc: String, bankName: String, accountName: String },
    days: { working: Number, paid: Number, lop: Number, unrecordedLeave: Number },
    earnings: { type: [line], default: [] },
    deductions: { type: [line], default: [] },
    /** Extra this month only: arrears, bonus (earning) or advance recovery (deduction). */
    adjustments: { type: [new mongoose.Schema({ name: { type: String, maxlength: 60 }, kind: { type: String, enum: ['earning', 'deduction'] }, amount: { type: Number, min: 0 } }, { _id: false })], default: [] },
    statutory: {
      pfWages: Number,
      epsWages: Number,
      pfEmployee: Number,
      pfEmployer: Number,
      epsEmployer: Number,
      edli: Number,
      pfAdmin: Number,
      esiWages: Number,
      esiEmployee: Number,
      esiEmployer: Number,
      pt: Number,
      tds: Number,
      tdsOverride: { type: Number, default: null },
      annualTaxable: Number,
      annualTax: Number,
      regime: String,
    },
    gross: { type: Number, default: 0 },
    totalDeductions: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    onHold: { type: Boolean, default: false },
    note: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true }
);

payslipSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
payslipSchema.index({ rootAccountId: 1, runId: 1, staffId: 1 }, { unique: true });
payslipSchema.index({ rootAccountId: 1, staffId: 1, month: -1 });

module.exports = mongoose.model('Payslip', payslipSchema);
