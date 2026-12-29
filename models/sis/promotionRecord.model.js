const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** Where a student went at the end of a year, and why. Kept forever as class history. */
const promotionRecordSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, maxlength: 32 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    fromClass: { type: String, default: '' },
    fromSection: { type: String, default: '' },
    fromRollNumber: { type: String, default: '' },
    toClass: { type: String, default: '' },
    toSection: { type: String, default: '' },
    result: { type: String, enum: ['promoted', 'detained', 'compartment', 'graduated'], required: true },
    percent: { type: Number, default: null },
    note: { type: String, default: '', maxlength: 500 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

promotionRecordSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
promotionRecordSchema.index({ rootAccountId: 1, academicYear: 1, studentId: 1 }, { unique: true });

module.exports = mongoose.model('PromotionRecord', promotionRecordSchema);
