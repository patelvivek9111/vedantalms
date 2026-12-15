const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** An out-pass: leaving the hostel and coming back. Parents are told at each step. */
const hostelLeaveSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    goingWith: { type: String, default: '', trim: true, maxlength: 200 },
    status: { type: String, enum: ['requested', 'approved', 'rejected', 'out', 'returned'], default: 'requested' },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    requestedByParent: { type: Boolean, default: false },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    leftAt: { type: Date, default: null },
    returnedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
hostelLeaveSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
hostelLeaveSchema.index({ rootAccountId: 1, status: 1, from: -1 });
hostelLeaveSchema.index({ rootAccountId: 1, studentId: 1, from: -1 });
module.exports = mongoose.model('HostelLeave', hostelLeaveSchema);
