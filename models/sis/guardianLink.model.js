const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** Who looks after a student, and what each guardian may do. */
const RELATIONSHIPS = ['mother', 'father', 'guardian', 'grandparent', 'sibling', 'relative', 'other'];

const guardianLinkSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    guardianId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guardian', required: true },
    relationship: { type: String, enum: RELATIONSHIPS, required: true },
    isPrimary: { type: Boolean, default: false },
    livesWithStudent: { type: Boolean, default: true },
    canPickUp: { type: Boolean, default: true },
    receivesCommunication: { type: Boolean, default: true },
    /** Can see grades, attendance and fees in the parent app. */
    canViewRecords: { type: Boolean, default: true },
    isFeePayer: { type: Boolean, default: false },
    /** Court order or custody note; when set, office staff should check it before releasing a child. */
    custodyNote: { type: String, default: '', trim: true, maxlength: 2000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

guardianLinkSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
guardianLinkSchema.index({ rootAccountId: 1, studentId: 1, guardianId: 1 }, { unique: true });
guardianLinkSchema.index({ rootAccountId: 1, guardianId: 1 });

guardianLinkSchema.statics.RELATIONSHIPS = RELATIONSHIPS;

module.exports = mongoose.model('GuardianLink', guardianLinkSchema);
