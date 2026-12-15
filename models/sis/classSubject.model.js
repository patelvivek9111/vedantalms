const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A subject taught to one class by one teacher, with how many periods a week. */
const classSubjectSchema = new mongoose.Schema(
  {
    classGroupId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, default: '', trim: true, maxlength: 32 },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    periodsPerWeek: { type: Number, default: 0, min: 0, max: 60 },
    /** At most this many periods of the subject on one day (timetable builder). */
    maxPerDay: { type: Number, default: 2, min: 1, max: 12 },
    /** Optional link to the LMS course where homework and materials live. */
    lmsCourseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  },
  { timestamps: true }
);

classSubjectSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
classSubjectSchema.index({ rootAccountId: 1, classGroupId: 1, subject: 1 }, { unique: true });
classSubjectSchema.index({ rootAccountId: 1, teacherId: 1 });

module.exports = mongoose.model('ClassSubject', classSubjectSchema);
