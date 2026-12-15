const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * A university exam session (regular or supplementary): forms, fee, papers, rooms and status.
 * draft -> forms_open -> forms_closed -> marks_open -> published
 */
const uniExamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    kind: { type: String, enum: ['regular', 'supplementary'], default: 'regular' },
    programIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    semesters: { type: [Number], default: [] },
    formOpens: { type: Date, default: null },
    formCloses: { type: Date, default: null },
    /** Exam fee in paise: per form, plus per backlog paper. */
    fee: { type: Number, default: 0, min: 0 },
    feePerBacklog: { type: Number, default: 0, min: 0 },
    minAttendance: { type: Number, default: 75, min: 0, max: 100 },
    papers: {
      type: [
        {
          courseCode: { type: String, required: true },
          date: { type: Date, required: true },
          session: { type: String, enum: ['FN', 'AN'], default: 'FN' },
          start: { type: String, default: '' },
          end: { type: String, default: '' },
        },
      ],
      default: [],
    },
    rooms: { type: [{ _id: false, name: String, capacity: Number, columns: Number }], default: [] },
    status: { type: String, enum: ['draft', 'forms_open', 'forms_closed', 'marks_open', 'published'], default: 'draft' },
    publishedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

uniExamSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
uniExamSchema.index({ rootAccountId: 1, termId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('UniExam', uniExamSchema);
