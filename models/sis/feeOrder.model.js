const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** An online payment started by a parent. Becomes a FeePayment once the gateway confirms it. */
const feeOrderSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    orderId: { type: String, required: true, maxlength: 80 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    demandIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FeeDemand' }],
    amount: { type: Number, required: true, min: 1 },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
    paymentId: { type: String, default: '' },
    feePaymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeePayment', default: null },
  },
  { timestamps: true }
);

feeOrderSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeOrderSchema.index({ provider: 1, orderId: 1 }, { unique: true });

module.exports = mongoose.model('FeeOrder', feeOrderSchema);
