const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * A double-entry voucher. Debits equal credits. Entries are never edited: a mistake is
 * put right by a reversing entry, so the audit trail stays whole. Automatic entries carry
 * their source, and the same source is never posted twice.
 */
const journalEntrySchema = new mongoose.Schema(
  {
    number: { type: String, required: true, maxlength: 24 },
    date: { type: Date, required: true },
    kind: { type: String, enum: ['receipt', 'payment', 'journal', 'contra'], default: 'journal' },
    narration: { type: String, default: '', maxlength: 500 },
    lines: {
      type: [new mongoose.Schema({ accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true }, debit: { type: Number, default: 0, min: 0 }, credit: { type: Number, default: 0, min: 0 }, note: { type: String, default: '', maxlength: 200 } }, { _id: true })],
      validate: [(v) => v.length >= 2, 'A voucher needs at least two lines'],
    },
    total: { type: Number, required: true, min: 0 },
    source: { type: { type: String, default: 'manual', maxlength: 40 }, id: { type: String, default: '' } },
    reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', default: null },
    reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

journalEntrySchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
journalEntrySchema.index({ rootAccountId: 1, number: 1 }, { unique: true });
journalEntrySchema.index({ rootAccountId: 1, date: 1 });
journalEntrySchema.index({ rootAccountId: 1, 'lines.accountId': 1, date: 1 });
journalEntrySchema.index({ rootAccountId: 1, 'source.type': 1, 'source.id': 1 }, { unique: true, partialFilterExpression: { 'source.id': { $gt: '' } } });

module.exports = mongoose.model('JournalEntry', journalEntrySchema);
