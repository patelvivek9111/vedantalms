const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** The asset register: furniture, computers, lab equipment, each with a tag number. */
const assetSchema = new mongoose.Schema(
  {
    tag: { type: String, required: true, trim: true, maxlength: 30 },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, default: '', trim: true, maxlength: 80 },
    location: { type: String, default: '', trim: true, maxlength: 120 },
    assignedTo: { type: String, default: '', trim: true, maxlength: 120 },
    serialNumber: { type: String, default: '', trim: true, maxlength: 80 },
    vendor: { type: String, default: '', trim: true, maxlength: 120 },
    purchaseDate: { type: Date, default: null },
    cost: { type: Number, default: 0, min: 0 },
    warrantyUntil: { type: Date, default: null },
    status: { type: String, enum: ['in_use', 'in_store', 'repair', 'disposed'], default: 'in_use' },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);
assetSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
assetSchema.index({ rootAccountId: 1, tag: 1 }, { unique: true });
assetSchema.index({ rootAccountId: 1, status: 1, category: 1 });
module.exports = mongoose.model('Asset', assetSchema);
