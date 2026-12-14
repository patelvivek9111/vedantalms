const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const demandLineSchema = new mongoose.Schema(
  {
    feeHeadId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    concession: { type: Number, default: 0, min: 0 },
    gstRate: { type: Number, default: 0 },
    gst: { type: Number, default: 0, min: 0 },
    /** amount - concession + gst */
    total: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/**
 * What one student owes for one instalment. Amounts in paise.
 * paid counts receipts against the fee lines; late fees are charged and paid separately in lateFeePaid.
 */
const feeDemandSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    academicYear: { type: String, required: true, maxlength: 32 },
    structureId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeStructure', default: null },
    instalmentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    label: { type: String, required: true, maxlength: 120 },
    dueDate: { type: Date, required: true },
    lines: { type: [demandLineSchema], default: [] },
    total: { type: Number, required: true, min: 0 },
    paid: { type: Number, default: 0, min: 0 },
    lateFeePaid: { type: Number, default: 0, min: 0 },
    lateFeeWaived: { type: Boolean, default: false },
    waived: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['open', 'partial', 'paid', 'waived', 'cancelled'], default: 'open' },
    note: { type: String, default: '', maxlength: 500 },
    remindedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

feeDemandSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeDemandSchema.index(
  { rootAccountId: 1, studentId: 1, structureId: 1, instalmentId: 1 },
  { unique: true, partialFilterExpression: { structureId: { $type: 'objectId' } } }
);
feeDemandSchema.index({ rootAccountId: 1, status: 1, dueDate: 1 });
feeDemandSchema.index({ rootAccountId: 1, studentId: 1, dueDate: 1 });

feeDemandSchema.virtual('balance').get(function balance() {
  return Math.max(0, this.total - this.paid - this.waived);
});

module.exports = mongoose.model('FeeDemand', feeDemandSchema);
