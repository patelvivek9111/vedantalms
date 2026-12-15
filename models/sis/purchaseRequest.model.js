const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A request to buy something. Any staff member asks; the school admin decides; the Office orders and receives. */
const purchaseRequestSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, trim: true, maxlength: 30 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    reason: { type: String, default: '', trim: true, maxlength: 2000 },
    lines: {
      type: [
        {
          itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem', default: null },
          name: { type: String, required: true, trim: true, maxlength: 200 },
          qty: { type: Number, required: true, min: 0.01 },
          unitCost: { type: Number, default: 0, min: 0 },
          _id: false,
        },
      ],
      validate: [(v) => v.length > 0 && v.length <= 50, 'Add 1 to 50 lines'],
    },
    total: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'ordered', 'received'], default: 'pending' },
    decisionNote: { type: String, default: '', trim: true, maxlength: 1000 },
    vendor: { type: String, default: '', trim: true, maxlength: 200 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
purchaseRequestSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
purchaseRequestSchema.index({ rootAccountId: 1, number: 1 }, { unique: true });
purchaseRequestSchema.index({ rootAccountId: 1, status: 1, createdAt: -1 });
module.exports = mongoose.model('PurchaseRequest', purchaseRequestSchema);
