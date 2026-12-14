const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A teacher covering another's period on one date. */
const substitutionSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true },
    timetableSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableSlot', required: true },
    classGroupId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
    periodIndex: { type: Number, required: true },
    originalTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    substituteTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, default: '', trim: true, maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

substitutionSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
substitutionSchema.index({ rootAccountId: 1, date: 1, timetableSlotId: 1 }, { unique: true });
substitutionSchema.index({ rootAccountId: 1, date: 1, substituteTeacherId: 1, periodIndex: 1 }, { unique: true });

module.exports = mongoose.model('Substitution', substitutionSchema);
