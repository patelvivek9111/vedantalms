const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One cell of the weekly timetable: a class, a day and a period, with its subject. */
const timetableSlotSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, trim: true, maxlength: 32 },
    classGroupId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
    day: { type: Number, required: true, min: 1, max: 7 },
    periodIndex: { type: Number, required: true, min: 0, max: 20 },
    classSubjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSubject', required: true },
    /** Copied from the subject so clash checks need no join. */
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    room: { type: String, default: '', trim: true, maxlength: 64 },
    locked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

timetableSlotSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
timetableSlotSchema.index({ rootAccountId: 1, academicYear: 1, classGroupId: 1, day: 1, periodIndex: 1 }, { unique: true });
timetableSlotSchema.index(
  { rootAccountId: 1, academicYear: 1, teacherId: 1, day: 1, periodIndex: 1 },
  { unique: true, partialFilterExpression: { teacherId: { $type: 'objectId' } } }
);
timetableSlotSchema.index(
  { rootAccountId: 1, academicYear: 1, room: 1, day: 1, periodIndex: 1 },
  { unique: true, partialFilterExpression: { room: { $gt: '' } } }
);

module.exports = mongoose.model('TimetableSlot', timetableSlotSchema);
