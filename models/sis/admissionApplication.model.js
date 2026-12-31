const mongoose = require('mongoose');
const { birthDateField, emailField, phoneField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');
const { QUOTAS } = require('./admissionCycle.model');

/** An enquiry that becomes an application, an offer and finally an enrolled student. */
const STAGES = [
  'enquiry',
  'applied',
  'test_scheduled',
  'under_review',
  'offered',
  'accepted',
  'enrolled',
  'waitlisted',
  'rejected',
  'withdrawn',
];
const SOURCES = ['walk_in', 'phone', 'website', 'referral', 'campaign', 'sibling', 'other'];
const DOCUMENT_TYPES = [
  'birth_certificate',
  'photo',
  'address_proof',
  'transfer_certificate',
  'previous_report_card',
  'aadhaar',
  'caste_certificate',
  'income_certificate',
  'disability_certificate',
  'medical_certificate',
  'other',
];
const DOCUMENT_STATUSES = ['pending', 'received', 'verified', 'rejected'];

const documentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: DOCUMENT_TYPES, required: true },
    status: { type: String, enum: DOCUMENT_STATUSES, default: 'pending' },
    fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    note: { type: String, default: '', trim: true, maxlength: 500 },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { _id: true }
);

const admissionApplicationSchema = new mongoose.Schema(
  {
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdmissionCycle', required: true },
    applicationNumber: { type: String, required: true, trim: true, maxlength: 64 },
    stage: { type: String, enum: STAGES, default: 'enquiry' },
    source: { type: String, enum: SOURCES, default: 'walk_in' },
    quota: { type: String, enum: QUOTAS, default: 'general' },
    classLevel: { type: String, required: true, trim: true, maxlength: 64 },
    applicant: {
      firstName: { type: String, required: true, trim: true, maxlength: 120 },
      middleName: { type: String, default: '', trim: true, maxlength: 120 },
      lastName: { type: String, default: '', trim: true, maxlength: 120 },
      dateOfBirth: { type: Date, default: null, validate: birthDateField },
      gender: { type: String, enum: ['female', 'male', 'other', 'undisclosed'], default: 'undisclosed' },
      socialCategory: { type: String, enum: ['general', 'obc', 'sc', 'st', 'ews', 'other', 'undisclosed'], default: 'undisclosed' },
      previousSchool: { type: String, default: '', trim: true, maxlength: 300 },
    },
    guardian: {
      name: { type: String, default: '', trim: true, maxlength: 200 },
      relationship: { type: String, default: 'guardian', trim: true, maxlength: 32 },
      phone: { type: String, default: '', trim: true, maxlength: 20, validate: phoneField },
      email: { type: String, default: '', trim: true, lowercase: true, maxlength: 200, validate: emailField },
    },
    /** Applicant has a brother or sister already in the school (StudentRecord). */
    siblingStudentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', default: null },
    documents: { type: [documentSchema], default: [] },
    test: {
      scheduledAt: { type: Date, default: null },
      score: { type: Number, default: null },
      maxScore: { type: Number, default: null },
      remarks: { type: String, default: '', trim: true, maxlength: 1000 },
    },
    offer: {
      offeredAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
      section: { type: String, default: '', trim: true, maxlength: 32 },
    },
    followUpAt: { type: Date, default: null },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: {
      type: [
        {
          text: { type: String, required: true, trim: true, maxlength: 2000 },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    stageHistory: {
      type: [
        {
          from: String,
          to: String,
          note: { type: String, default: '' },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    /** Set when the family applied through the online form. */
    submittedOnline: {
      at: { type: Date, default: null },
      ip: { type: String, default: '' },
    },
    studentRecordId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

admissionApplicationSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
admissionApplicationSchema.index({ rootAccountId: 1, applicationNumber: 1 }, { unique: true });
admissionApplicationSchema.index({ rootAccountId: 1, cycleId: 1, stage: 1, classLevel: 1 });
admissionApplicationSchema.index({ rootAccountId: 1, 'guardian.phone': 1 });
admissionApplicationSchema.index({ rootAccountId: 1, followUpAt: 1 });

admissionApplicationSchema.statics.STAGES = STAGES;
admissionApplicationSchema.statics.SOURCES = SOURCES;
admissionApplicationSchema.statics.DOCUMENT_TYPES = DOCUMENT_TYPES;
admissionApplicationSchema.statics.DOCUMENT_STATUSES = DOCUMENT_STATUSES;

module.exports = mongoose.model('AdmissionApplication', admissionApplicationSchema);
