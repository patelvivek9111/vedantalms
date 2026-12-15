const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A student's marks in one subject of one exam. `marks` maps component key -> marks. */
const examMarkSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    classGroupId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
    classSubjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSubject', required: true },
    subject: { type: String, required: true, maxlength: 120 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    marks: { type: Map, of: Number, default: {} },
    absent: { type: Boolean, default: false },
    total: { type: Number, default: 0 },
    maxTotal: { type: Number, default: 0 },
    remark: { type: String, default: '', maxlength: 300 },
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

examMarkSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
examMarkSchema.index({ rootAccountId: 1, examId: 1, classSubjectId: 1, studentId: 1 }, { unique: true });
examMarkSchema.index({ rootAccountId: 1, studentId: 1, examId: 1 });

module.exports = mongoose.model('ExamMark', examMarkSchema);
