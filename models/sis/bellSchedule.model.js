const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** The school day: which days classes run and the periods with their times. */
const periodSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true, min: 0, max: 20 },
    label: { type: String, default: '', trim: true, maxlength: 32 },
    start: { type: String, required: true, match: [/^\d{2}:\d{2}$/, 'Use HH:MM'] },
    end: { type: String, required: true, match: [/^\d{2}:\d{2}$/, 'Use HH:MM'] },
    isBreak: { type: Boolean, default: false },
    /** Days this period runs (1=Mon … 7=Sun). Empty means every day in the schedule. */
    days: { type: [Number], default: undefined },
  },
  { _id: false }
);

const bellScheduleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    isDefault: { type: Boolean, default: false },
    /** 1 = Monday … 7 = Sunday. Most Indian schools run Monday to Saturday. */
    days: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
    periods: { type: [periodSchema], default: [] },
  },
  { timestamps: true }
);

bellScheduleSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
bellScheduleSchema.index({ rootAccountId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('BellSchedule', bellScheduleSchema);
