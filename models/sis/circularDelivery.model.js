const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One recipient of a circular: who, which children it is about, how it went out, and when it was read. */
const channelStatusSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: ['in_app', 'email', 'sms', 'whatsapp'], required: true },
    status: { type: String, enum: ['sent', 'failed', 'skipped'], required: true },
    reason: { type: String, default: '', maxlength: 300 },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const circularDeliverySchema = new mongoose.Schema(
  {
    circularId: { type: mongoose.Schema.Types.ObjectId, ref: 'Circular', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    guardianId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guardian', default: null },
    studentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord' }],
    group: { type: String, enum: ['parents', 'students', 'staff'], required: true },
    name: { type: String, default: '', maxlength: 250 },
    email: { type: String, default: '', maxlength: 200 },
    phone: { type: String, default: '', maxlength: 20 },
    channels: { type: [channelStatusSchema], default: [] },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

circularDeliverySchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
circularDeliverySchema.index({ rootAccountId: 1, circularId: 1 });
circularDeliverySchema.index({ rootAccountId: 1, userId: 1, createdAt: -1 });

module.exports = mongoose.model('CircularDelivery', circularDeliverySchema);
