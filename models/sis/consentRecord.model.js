const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * Evidence of consent (DPDP Act 2023 and Rules 2025; APAAR generation; photo use and so on).
 * Append-only: a change of mind is a new record, so the history can always be shown.
 */
const CONSENT_PURPOSES = [
  'data_processing',
  'apaar_id',
  'photo_publication',
  'communication_sms',
  'communication_whatsapp',
  'health_information',
  'trips_and_events',
  'other',
];
const CONSENT_DECISIONS = ['granted', 'refused', 'withdrawn'];
const CONSENT_METHODS = ['paper_form', 'digital', 'verbal_recorded', 'other'];

const consentRecordSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    /** The guardian who decided (for under-18 learners), or null when the adult learner did. */
    guardianId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guardian', default: null },
    purpose: { type: String, enum: CONSENT_PURPOSES, required: true },
    decision: { type: String, enum: CONSENT_DECISIONS, required: true },
    method: { type: String, enum: CONSENT_METHODS, default: 'paper_form' },
    note: { type: String, default: '', trim: true, maxlength: 1000 },
    decidedAt: { type: Date, default: Date.now },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

consentRecordSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
consentRecordSchema.index({ rootAccountId: 1, studentId: 1, purpose: 1, decidedAt: -1 });

// Consent history is append-only.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne']) {
  consentRecordSchema.pre(op, function blockChange() {
    if (this.getOptions && this.getOptions().allowConsentPurge) return;
    throw new Error('Consent records cannot be changed or deleted; record a new decision instead');
  });
}

consentRecordSchema.statics.CONSENT_PURPOSES = CONSENT_PURPOSES;
consentRecordSchema.statics.CONSENT_DECISIONS = CONSENT_DECISIONS;
consentRecordSchema.statics.CONSENT_METHODS = CONSENT_METHODS;

module.exports = mongoose.model('ConsentRecord', consentRecordSchema);
