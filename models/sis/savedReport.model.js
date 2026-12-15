const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A custom student report someone saved: which columns, filters and sort. Shared reports are visible to the whole Office. */
const savedReportSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    columns: { type: [String], default: [] },
    filters: { type: mongoose.Schema.Types.Mixed, default: {} },
    sort: { type: String, default: '', maxlength: 64 },
    shared: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

savedReportSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
savedReportSchema.index({ rootAccountId: 1, createdBy: 1, name: 1 });

module.exports = mongoose.model('SavedReport', savedReportSchema);
