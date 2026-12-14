const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A kind of fee: tuition, transport, exam, books and so on. Amounts are in paise. */
const feeHeadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },
    /** GST rate in percent. School education services are usually exempt (0). */
    gstRate: { type: Number, default: 0, enum: [0, 5, 12, 18, 28] },
    hsnSac: { type: String, default: '', trim: true, maxlength: 8 },
    refundable: { type: Boolean, default: false },
    /** Income ledger name for the Tally export; defaults to the head's name. */
    ledgerName: { type: String, default: '', trim: true, maxlength: 100 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

feeHeadSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
feeHeadSchema.index({ rootAccountId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('FeeHead', feeHeadSchema);
