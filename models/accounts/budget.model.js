const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** The year's budget for one income or expense account (financial year April to March). */
const budgetSchema = new mongoose.Schema(
  {
    year: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

budgetSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
budgetSchema.index({ rootAccountId: 1, year: 1, accountId: 1 }, { unique: true });

module.exports = mongoose.model('Budget', budgetSchema);
