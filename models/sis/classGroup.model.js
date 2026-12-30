const mongoose = require('mongoose');
const { academicYearField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * A school homeroom class for one academic year, e.g. class 8 section A in 2027-28.
 * Students belong to it through StudentRecord.classLevel + section.
 */
const classGroupSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, trim: true, maxlength: 32, validate: academicYearField },
    classLevel: { type: String, required: true, trim: true, maxlength: 64 },
    section: { type: String, default: '', trim: true, uppercase: true, maxlength: 32 },
    classTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    room: { type: String, default: '', trim: true, maxlength: 64 },
    capacity: { type: Number, default: null, min: 0 },
    /** Optional bell schedule (period times) for this class; else the school default. */
    bellScheduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'BellSchedule', default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

classGroupSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
classGroupSchema.index({ rootAccountId: 1, academicYear: 1, classLevel: 1, section: 1 }, { unique: true });
classGroupSchema.index({ rootAccountId: 1, classTeacherId: 1 });

classGroupSchema.virtual('label').get(function label() {
  return this.section ? `${this.classLevel}-${this.section}` : this.classLevel;
});

module.exports = mongoose.model('ClassGroup', classGroupSchema);
