const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A bill the school paid (or owes): electricity, repairs, stationery. Posted to the books when saved. */
const expenseSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, maxlength: 24 },
    date: { type: Date, required: true },
    vendor: { type: String, required: true, trim: true, maxlength: 160 },
    vendorGstin: { type: String, default: '', uppercase: true, trim: true, match: [/^(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/, 'GSTIN is 15 characters'] },
    billNumber: { type: String, default: '', trim: true, maxlength: 40 },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true },
    amount: { type: Number, required: true, min: 1 },
    gstRate: { type: Number, default: 0, enum: [0, 5, 12, 18, 28] },
    gst: { type: Number, default: 0, min: 0 },
    /** Schools usually cannot claim GST back; leave false unless the CA says so. */
    claimGst: { type: Boolean, default: false },
    tdsDeducted: { type: Number, default: 0, min: 0 },
    paidFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true },
    mode: { type: String, enum: ['cash', 'cheque', 'upi', 'bank_transfer', 'card'], default: 'bank_transfer' },
    reference: { type: String, default: '', maxlength: 80 },
    note: { type: String, default: '', maxlength: 300 },
    purchaseRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseRequest', default: null },
    journalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', default: null },
    status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

expenseSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
expenseSchema.index({ rootAccountId: 1, number: 1 }, { unique: true });
expenseSchema.index({ rootAccountId: 1, date: -1 });

module.exports = mongoose.model('Expense', expenseSchema);
