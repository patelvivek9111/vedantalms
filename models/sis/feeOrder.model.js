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
    /**
     * needs_office: the gateway took the money but it could not go on the bills (they were paid at the
     * counter meanwhile). The Office sees these on the fees desk and records or refunds them.
     * refunded: the Office refunded it from the gateway dashboard.
     */
    status: { type: String, enum: ['created', 'paid', 'failed', 'needs_office', 'refunded'], default: 'created' },
    paidAt: { type: Date, default: null },
    officeNote: { type: String, default: '', maxlength: 500 },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    paymentId: { type: String, default: '' },
    feePaymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeePayment', default: null },
  },
  { timestamps: true }
);

feeOrderSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeOrderSchema.index({ provider: 1, orderId: 1 }, { unique: true });
feeOrderSchema.index({ rootAccountId: 1, status: 1, updatedAt: -1 });

module.exports = mongoose.model('FeeOrder', feeOrderSchema);
