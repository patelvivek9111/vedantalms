const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One per school: receipt details, GST, accounting ledgers and the unpaid-fee hold rule. */
const feeSettingsSchema = new mongoose.Schema(
  {
    legalName: { type: String, default: '', trim: true, maxlength: 200 },
    address: { type: String, default: '', trim: true, maxlength: 500 },
    gstin: { type: String, default: '', trim: true, uppercase: true, maxlength: 15 },
    /** Two-digit GST state code of the school, for CGST+SGST vs IGST. */
    stateCode: { type: String, default: '', trim: true, maxlength: 2 },
    pan: { type: String, default: '', trim: true, uppercase: true, maxlength: 10 },
    receiptPrefix: { type: String, default: 'RCPT', trim: true, maxlength: 16 },
    receiptFooter: { type: String, default: '', trim: true, maxlength: 500 },
    cashLedger: { type: String, default: 'Cash', trim: true, maxlength: 100 },
    bankLedger: { type: String, default: 'Bank', trim: true, maxlength: 100 },
    studentLedgerPrefix: { type: String, default: '', trim: true, maxlength: 40 },
    /** Put a hold on certificates and report cards when overdue fees exceed this (paise). 0 = never. */
    holdThreshold: { type: Number, default: 0, min: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

feeSettingsSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeSettingsSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('FeeSettings', feeSettingsSchema);
