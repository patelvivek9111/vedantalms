const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One per school: when the books start, and the date up to which they are closed. */
const accountsSettingsSchema = new mongoose.Schema(
  {
    booksFrom: { type: Date, default: null },
    closedUpTo: { type: Date, default: null },
    /** Post fee receipts, payroll and expenses to the books automatically. */
    autoPost: { type: Boolean, default: true },
    gstin: { type: String, default: '', uppercase: true, maxlength: 15 },
  },
  { timestamps: true }
);

accountsSettingsSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
accountsSettingsSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('AccountsSettings', accountsSettingsSchema);
