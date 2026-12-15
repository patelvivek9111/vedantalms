const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A student's form for a university exam session: papers, fee, eligibility, hall ticket and seats. */
const examFormSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'UniExam', required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    semester: { type: Number, default: 0 },
    courses: { type: [{ _id: false, courseCode: String, title: String, credits: Number, backlog: Boolean }], default: [] },
    fee: { type: Number, default: 0 },
    feePaid: { type: Boolean, default: false },
    feeReference: { type: String, default: '', trim: true, maxlength: 80 },
    attendancePercent: { type: Number, default: null },
    condoned: { type: Boolean, default: false },
    condoneReason: { type: String, default: '', trim: true, maxlength: 300 },
    status: { type: String, enum: ['submitted', 'approved', 'rejected'], default: 'submitted' },
    rejectReason: { type: String, default: '', trim: true, maxlength: 300 },
    hallTicketNumber: { type: String, default: '' },
    verifyCode: { type: String, default: '' },
    seats: { type: [{ _id: false, courseCode: String, date: Date, session: String, room: String, seat: Number }], default: [] },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

examFormSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
examFormSchema.index({ rootAccountId: 1, examId: 1, studentId: 1 }, { unique: true });
examFormSchema.index({ verifyCode: 1 }, { partialFilterExpression: { verifyCode: { $gt: '' } } });

module.exports = mongoose.model('ExamForm', examFormSchema);
