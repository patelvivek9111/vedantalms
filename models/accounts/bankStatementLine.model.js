const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One line from an uploaded bank statement, matched (or not yet) to a line in the books. */
const bankStatementLineSchema = new mongoose.Schema(
  {
    bankAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true },
    date: { type: Date, required: true },
    description: { type: String, default: '', maxlength: 300 },
    reference: { type: String, default: '', maxlength: 80 },
    /** Money in is positive, money out negative. */
    amount: { type: Number, required: true },
    balance: { type: Number, default: null },
    fingerprint: { type: String, required: true },
    matched: { journalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', default: null }, lineId: { type: mongoose.Schema.Types.ObjectId, default: null }, by: { type: String, enum: ['auto', 'manual', ''], default: '' }, at: { type: Date, default: null } },
    importedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

bankStatementLineSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
bankStatementLineSchema.index({ rootAccountId: 1, bankAccountId: 1, fingerprint: 1 }, { unique: true });
bankStatementLineSchema.index({ rootAccountId: 1, bankAccountId: 1, date: 1 });

module.exports = mongoose.model('BankStatementLine', bankStatementLineSchema);
