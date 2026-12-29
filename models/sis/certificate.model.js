const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const CERTIFICATE_TYPES = ['bonafide', 'tc', 'character', 'migration'];

/**
 * An issued certificate. `data` is a frozen copy of what was printed, so a later edit to the
 * student record never changes a certificate already handed out. `verifyCode` backs the QR code.
 */
const certificateSchema = new mongoose.Schema(
  {
    type: { type: String, enum: CERTIFICATE_TYPES, required: true },
    number: { type: String, required: true, trim: true, maxlength: 40 },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    verifyCode: { type: String, required: true },
    duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Certificate', default: null },
    status: { type: String, enum: ['issued', 'cancelled'], default: 'issued' },
    cancelReason: { type: String, default: '', trim: true, maxlength: 500 },
    cancelledAt: { type: Date, default: null },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    issuedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

certificateSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
certificateSchema.index({ rootAccountId: 1, number: 1 }, { unique: true });
certificateSchema.index({ verifyCode: 1 }, { unique: true });
certificateSchema.index({ rootAccountId: 1, studentId: 1, type: 1, issuedAt: -1 });
// One original transfer certificate at a time, even when two staff press Issue together.
certificateSchema.index(
  { rootAccountId: 1, studentId: 1 },
  { name: 'one_original_tc', unique: true, partialFilterExpression: { type: 'tc', status: 'issued', duplicateOf: null } }
);

module.exports = mongoose.model('Certificate', certificateSchema);
module.exports.CERTIFICATE_TYPES = CERTIFICATE_TYPES;
