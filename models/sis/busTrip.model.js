const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * One run of a route: the morning pick-up or the afternoon drop. Records which stops parents
 * were alerted for, who boarded and got off, and a short trail of positions.
 */
const busTripSchema = new mongoose.Schema(
  {
    routeId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportRoute', required: true },
    direction: { type: String, enum: ['pickup', 'drop'], required: true },
    startedAt: { type: Date, default: Date.now },
    endedAt: { type: Date, default: null },
    alertedStops: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    events: {
      type: [
        {
          studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
          kind: { type: String, enum: ['boarded', 'dropped', 'absent'], required: true },
          at: { type: Date, default: Date.now },
          _id: false,
        },
      ],
      default: [],
    },
    trail: {
      type: [{ lat: Number, lng: Number, at: Date, _id: false }],
      default: [],
    },
  },
  { timestamps: true }
);

busTripSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
busTripSchema.index({ rootAccountId: 1, routeId: 1, startedAt: -1 });
busTripSchema.index({ rootAccountId: 1, endedAt: 1 });

module.exports = mongoose.model('BusTrip', busTripSchema);
