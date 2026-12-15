const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A staff leave request. Days count working days, half days as 0.5. */
const staffLeaveSchema = new mongoose.Schema(
  {
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffRecord', required: true },
    typeCode: { type: String, required: true, uppercase: true, maxlength: 8 },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    halfDay: { type: Boolean, default: false },
    days: { type: Number, required: true, min: 0.5 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: { type: String, enum: ['requested', 'approved', 'rejected', 'cancelled'], default: 'requested' },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '', maxlength: 300 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

staffLeaveSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
staffLeaveSchema.index({ rootAccountId: 1, staffId: 1, from: -1 });
staffLeaveSchema.index({ rootAccountId: 1, status: 1, from: 1 });

module.exports = mongoose.model('StaffLeave', staffLeaveSchema);
