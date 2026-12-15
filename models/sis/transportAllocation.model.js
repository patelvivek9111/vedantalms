const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A student's seat on a route, at one stop. Only one active allocation per student. */
const transportAllocationSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    routeId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportRoute', required: true },
    stopId: { type: mongoose.Schema.Types.ObjectId, required: true },
    direction: { type: String, enum: ['both', 'pickup', 'drop'], default: 'both' },
    from: { type: Date, default: Date.now },
    to: { type: Date, default: null },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

transportAllocationSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
transportAllocationSchema.index({ rootAccountId: 1, studentId: 1 }, { unique: true, partialFilterExpression: { active: true } });
transportAllocationSchema.index({ rootAccountId: 1, routeId: 1, active: 1 });

module.exports = mongoose.model('TransportAllocation', transportAllocationSchema);
