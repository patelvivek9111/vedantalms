const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * One attendance register for one class on one date: the whole day (period -1)
 * or one period when the school takes period-wise attendance.
 */
const STATUSES = ['present', 'absent', 'late', 'half_day', 'leave', 'excused'];

const entrySchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    status: { type: String, enum: STATUSES, required: true },
    note: { type: String, default: '', trim: true, maxlength: 300 },
  },
  { _id: false }
);

const dailyAttendanceSchema = new mongoose.Schema(
  {
    classGroupId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
    academicYear: { type: String, required: true, trim: true, maxlength: 32 },
    /** Midnight UTC of the school day. */
    date: { type: Date, required: true },
    period: { type: Number, default: -1, min: -1, max: 20 },
    entries: { type: [entrySchema], default: [] },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    markedAt: { type: Date, default: Date.now },
    /** Each save after the first is kept, so corrections are traceable. */
    revisions: {
      type: [
        {
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          at: { type: Date, default: Date.now },
          changes: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    /** Parents have been told about today's absences. */
    alertsSentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

dailyAttendanceSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
dailyAttendanceSchema.index({ rootAccountId: 1, classGroupId: 1, date: 1, period: 1 }, { unique: true });
dailyAttendanceSchema.index({ rootAccountId: 1, date: 1 });
dailyAttendanceSchema.index({ rootAccountId: 1, 'entries.studentId': 1, date: 1 });

dailyAttendanceSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model('DailyAttendance', dailyAttendanceSchema);
