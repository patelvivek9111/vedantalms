const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const roomSchema = new mongoose.Schema({
  number: { type: String, required: true, trim: true, maxlength: 20 },
  floor: { type: String, default: '', trim: true, maxlength: 20 },
  beds: { type: Number, default: 2, min: 1, max: 40 },
});
const menuSchema = new mongoose.Schema(
  {
    day: { type: Number, min: 0, max: 6, required: true },
    meal: { type: String, enum: ['breakfast', 'lunch', 'snacks', 'dinner'], required: true },
    items: { type: String, default: '', trim: true, maxlength: 300 },
  },
  { _id: false }
);

/** A hostel block with its rooms, warden and weekly mess menu. */
const hostelSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    gender: { type: String, enum: ['boys', 'girls', 'mixed'], default: 'mixed' },
    wardenName: { type: String, default: '', trim: true, maxlength: 120 },
    wardenPhone: { type: String, default: '', trim: true, maxlength: 20 },
    rooms: { type: [roomSchema], default: [] },
    menu: { type: [menuSchema], default: [] },
    /** Yearly fees in paise, for the fees module. */
    roomFee: { type: Number, default: 0, min: 0 },
    messFee: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
hostelSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
hostelSchema.index({ rootAccountId: 1, name: 1 });
module.exports = mongoose.model('Hostel', hostelSchema);
