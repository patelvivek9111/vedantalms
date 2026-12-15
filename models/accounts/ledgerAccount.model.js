const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One account in the school's chart of accounts. `key` marks the accounts automatic postings use. */
const ledgerAccountSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, maxlength: 12 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: ['asset', 'liability', 'equity', 'income', 'expense'], required: true },
    group: { type: String, default: '', trim: true, maxlength: 80 },
    key: { type: String, default: '', maxlength: 60 },
    /** Bank accounts can be reconciled against statements. */
    isBank: { type: Boolean, default: false },
    openingBalance: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ledgerAccountSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
ledgerAccountSchema.index({ rootAccountId: 1, code: 1 }, { unique: true });
ledgerAccountSchema.index({ rootAccountId: 1, key: 1 }, { unique: true, partialFilterExpression: { key: { $gt: '' } } });

module.exports = mongoose.model('LedgerAccount', ledgerAccountSchema);
