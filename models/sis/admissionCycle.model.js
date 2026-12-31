const mongoose = require('mongoose');
const { academicYearField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * One admissions intake, e.g. "2027-28". Holds the seat matrix: seats per class and
 * quota (general, RTE 25% under Section 12(1)(c), management, staff ward, sibling).
 */
const QUOTAS = ['general', 'rte', 'management', 'staff_ward', 'sibling', 'other'];

const seatSchema = new mongoose.Schema(
  {
    classLevel: { type: String, required: true, trim: true, maxlength: 64 },
    quota: { type: String, enum: QUOTAS, default: 'general' },
    capacity: { type: Number, required: true, min: 0, max: 100000 },
  },
  { _id: false }
);

const admissionCycleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    academicYear: { type: String, default: '', trim: true, maxlength: 32, validate: academicYearField },
    opensAt: { type: Date, default: null },
    closesAt: { type: Date, default: null },
    isOpen: { type: Boolean, default: true },
    /** Prefix for application numbers in this cycle, e.g. "APP27-". */
    applicationPrefix: { type: String, default: 'APP-', trim: true, maxlength: 24 },
    /** Prefix for admission numbers given at enrolment, e.g. "2027/". Blank means "ADM-". */
    admissionNumberPrefix: { type: String, default: '', trim: true, maxlength: 24 },
    /** Online application form: off until the school turns it on; the link carries publicToken. */
    publicFormEnabled: { type: Boolean, default: false },
    publicToken: { type: String, default: null },
    publicFormIntro: { type: String, default: '', trim: true, maxlength: 2000 },
    seats: { type: [seatSchema], default: [] },
    /** Documents every applicant must hand in before an offer. */
    requiredDocuments: { type: [String], default: ['birth_certificate', 'photo', 'address_proof'] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

admissionCycleSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
admissionCycleSchema.index({ rootAccountId: 1, name: 1 }, { unique: true });
admissionCycleSchema.index({ publicToken: 1 }, { unique: true, partialFilterExpression: { publicToken: { $type: 'string' } } });

admissionCycleSchema.statics.QUOTAS = QUOTAS;

module.exports = mongoose.model('AdmissionCycle', admissionCycleSchema);
