const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A URL the school admin asked MySl8te to call when something happens (a payment, a new student). */
const webhookEndpointSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true, maxlength: 500 },
    description: { type: String, default: '', trim: true, maxlength: 200 },
    events: { type: [String], default: [] },
    /** Signing secret (whsec_...). Sent to the admin once, when made or rotated. */
    secret: { type: String, required: true, select: false },
    active: { type: Boolean, default: true },
    consecutiveFailures: { type: Number, default: 0 },
    disabledReason: { type: String, default: '' },
    lastDeliveryAt: { type: Date, default: null },
    lastStatus: { type: Number, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

webhookEndpointSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
webhookEndpointSchema.index({ rootAccountId: 1, active: 1, events: 1 });

module.exports = mongoose.model('WebhookEndpoint', webhookEndpointSchema);
