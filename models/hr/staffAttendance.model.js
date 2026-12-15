const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const STATUSES = ['present', 'absent', 'half_day', 'leave', 'on_duty', 'holiday'];

/** The staff register for one day. */
const staffAttendanceSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true },
    entries: {
      type: [
        new mongoose.Schema(
          {
            staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffRecord', required: true },
            status: { type: String, enum: STATUSES, required: true },
            inTime: { type: String, default: '', match: [/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Time is HH:MM'] },
            outTime: { type: String, default: '', match: [/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Time is HH:MM'] },
            note: { type: String, default: '', maxlength: 200 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

staffAttendanceSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
staffAttendanceSchema.index({ rootAccountId: 1, date: 1 }, { unique: true });
staffAttendanceSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model('StaffAttendance', staffAttendanceSchema);
