const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A student's bed in a hostel room. One active bed per student, one student per bed. */
const hostelAllocationSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
    roomId: { type: mongoose.Schema.Types.ObjectId, required: true },
    bed: { type: Number, required: true, min: 1, max: 40 },
    from: { type: Date, default: Date.now },
    to: { type: Date, default: null },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);
hostelAllocationSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
hostelAllocationSchema.index({ rootAccountId: 1, studentId: 1 }, { unique: true, partialFilterExpression: { active: true } });
hostelAllocationSchema.index({ rootAccountId: 1, roomId: 1, bed: 1 }, { unique: true, partialFilterExpression: { active: true } });
module.exports = mongoose.model('HostelAllocation', hostelAllocationSchema);
