const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const PAYMENT_MODES = ['cash', 'cheque', 'dd', 'upi', 'card', 'bank_transfer', 'online'];

const allocationSchema = new mongoose.Schema(
  {
    demandId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeDemand', required: true },
    label: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0 },
    lateFee: { type: Number, default: 0, min: 0 },
    /** Per-head split of `amount`, for GST and the Tally export. */
    heads: [
      {
        _id: false,
        feeHeadId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead' },
        name: String,
        taxable: Number,
        gstRate: Number,
        gst: Number,
      },
    ],
  },
  { _id: false }
);

/** A receipt. Amounts in paise. Receipts are never deleted: they are cancelled or marked bounced. */
const feePaymentSchema = new mongoose.Schema(
  {
    receiptNumber: { type: String, required: true, maxlength: 40 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    paidOn: { type: Date, required: true },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    reference: { type: String, default: '', trim: true, maxlength: 120 },
    bank: { type: String, default: '', trim: true, maxlength: 120 },
    payerName: { type: String, default: '', trim: true, maxlength: 200 },
    amount: { type: Number, required: true, min: 1 },
    allocations: { type: [allocationSchema], default: [] },
    status: { type: String, enum: ['valid', 'cancelled', 'bounced'], default: 'valid' },
    statusReason: { type: String, default: '', maxlength: 500 },
    statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    statusChangedAt: { type: Date, default: null },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Online payments: the gateway's order and payment ids. */
    gateway: {
      provider: { type: String, default: '' },
      orderId: { type: String, default: '' },
      paymentId: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

feePaymentSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feePaymentSchema.index({ rootAccountId: 1, receiptNumber: 1 }, { unique: true });
feePaymentSchema.index({ rootAccountId: 1, studentId: 1, paidOn: -1 });
feePaymentSchema.index({ rootAccountId: 1, paidOn: -1 });
feePaymentSchema.index(
  { rootAccountId: 1, 'gateway.paymentId': 1 },
  { unique: true, partialFilterExpression: { 'gateway.paymentId': { $gt: '' } } }
);

module.exports = mongoose.model('FeePayment', feePaymentSchema);
module.exports.PAYMENT_MODES = PAYMENT_MODES;
