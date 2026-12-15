const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A stock item (chalk, paper, lab chemicals) with its current quantity and a running log of moves. */
const inventoryItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, default: '', trim: true, maxlength: 80 },
    unit: { type: String, default: 'pcs', trim: true, maxlength: 20 },
    location: { type: String, default: '', trim: true, maxlength: 120 },
    stock: { type: Number, default: 0 },
    reorderLevel: { type: Number, default: 0, min: 0 },
    moves: {
      type: [
        {
          qty: { type: Number, required: true },
          kind: { type: String, enum: ['received', 'issued', 'adjusted'], required: true },
          note: { type: String, default: '', trim: true, maxlength: 300 },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          at: { type: Date, default: Date.now },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);
inventoryItemSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
inventoryItemSchema.index({ rootAccountId: 1, name: 1 });
module.exports = mongoose.model('InventoryItem', inventoryItemSchema);
