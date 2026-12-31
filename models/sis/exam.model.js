const mongoose = require('mongoose');
const { academicYearField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const componentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 20 },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    maxMarks: { type: Number, required: true, min: 1, max: 1000 },
  },
  { _id: false }
);

const paperSchema = new mongoose.Schema(
  {
    classLevel: { type: String, required: true, trim: true, maxlength: 64 },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    date: { type: Date, required: true },
    start: { type: String, default: '', maxlength: 5 },
    end: { type: String, default: '', maxlength: 5 },
    room: { type: String, default: '', maxlength: 40 },
  },
  { _id: true }
);

/**
 * One exam (unit test, half-yearly, annual...) for some classes in a year.
 * Status: draft -> marks_open -> locked -> published (parents see results).
 */
const examSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, trim: true, maxlength: 32, validate: academicYearField },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    /** Report cards group exams into terms (Term 1, Term 2) in the order given. */
    term: { type: String, default: 'Term 1', trim: true, maxlength: 40 },
    /** Share of the term result (percent). Exams in a term are combined by weight. */
    weight: { type: Number, default: 100, min: 0, max: 100 },
    classLevels: { type: [String], default: [] },
    components: { type: [componentSchema], default: [{ key: 'theory', label: 'Marks', maxMarks: 100 }] },
    papers: { type: [paperSchema], default: [] },
    status: { type: String, enum: ['draft', 'marks_open', 'locked', 'published'], default: 'draft' },
    publishedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

examSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
examSchema.index({ rootAccountId: 1, academicYear: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Exam', examSchema);
