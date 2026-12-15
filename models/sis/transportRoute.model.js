const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const stopSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  order: { type: Number, default: 0, min: 0, max: 200 },
  pickupTime: { type: String, default: '', match: [/^(\d{2}:\d{2})?$/, 'Use HH:MM'] },
  dropTime: { type: String, default: '', match: [/^(\d{2}:\d{2})?$/, 'Use HH:MM'] },
  lat: { type: Number, default: null, min: -90, max: 90 },
  lng: { type: Number, default: null, min: -180, max: 180 },
  /** Yearly transport fee for this stop, in paise. Used by the fees module as a fee head amount. */
  fee: { type: Number, default: 0, min: 0 },
});

/**
 * A bus route: the vehicle, its crew, and the stops in order. `trackingToken` is the secret
 * in the tracking link the attendant's phone or GPS device uses; the Office can change it.
 */
const transportRouteSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },
    vehicle: {
      number: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },
      capacity: { type: Number, default: 40, min: 1, max: 120 },
      driverName: { type: String, default: '', trim: true, maxlength: 120 },
      driverPhone: { type: String, default: '', trim: true, maxlength: 20 },
      attendantName: { type: String, default: '', trim: true, maxlength: 120 },
      attendantPhone: { type: String, default: '', trim: true, maxlength: 20 },
    },
    stops: { type: [stopSchema], default: [] },
    active: { type: Boolean, default: true },
    trackingToken: { type: String, required: true },
    /** Alert parents when the bus is this close to their stop. */
    alertRadiusMeters: { type: Number, default: 800, min: 100, max: 5000 },
    lastPosition: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      speedKmh: { type: Number, default: null },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

transportRouteSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
transportRouteSchema.index({ rootAccountId: 1, name: 1 });
transportRouteSchema.index({ trackingToken: 1 }, { unique: true });

module.exports = mongoose.model('TransportRoute', transportRouteSchema);
