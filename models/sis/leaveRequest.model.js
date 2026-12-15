const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A parent's (or the office's) request for a student to be away on some days. */
const leaveRequestSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    fromDate: { type: Date, required: true },
    toDate: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    type: { type: String, enum: ['sick', 'family', 'travel', 'other'], default: 'other' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

leaveRequestSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
leaveRequestSchema.index({ rootAccountId: 1, studentId: 1, fromDate: 1 });
leaveRequestSchema.index({ rootAccountId: 1, status: 1, fromDate: 1 });

module.exports = mongoose.model('LeaveRequest', leaveRequestSchema);
