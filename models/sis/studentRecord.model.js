const mongoose = require('mongoose');
const { birthDateField, emailField, phoneField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * SIS student master record: one per learner per school, whether or not they ever sign in.
 * The optional `userId` links the record to the learner's LMS login.
 */
const STUDENT_STATUSES = ['applicant', 'enrolled', 'alumni', 'withdrawn', 'transferred'];
const GENDERS = ['female', 'male', 'other', 'undisclosed'];
const SOCIAL_CATEGORIES = ['general', 'obc', 'sc', 'st', 'ews', 'other', 'undisclosed'];
const APAAR_STATUSES = ['not_started', 'pending', 'linked', 'refused', 'nogen'];

const addressSchema = new mongoose.Schema(
  {
    line1: { type: String, default: '', trim: true, maxlength: 300 },
    line2: { type: String, default: '', trim: true, maxlength: 300 },
    city: { type: String, default: '', trim: true, maxlength: 120 },
    district: { type: String, default: '', trim: true, maxlength: 120 },
    state: { type: String, default: '', trim: true, maxlength: 120 },
    pincode: { type: String, default: '', trim: true, maxlength: 12 },
    country: { type: String, default: 'India', trim: true, maxlength: 80 },
  },
  { _id: false }
);

const studentRecordSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Photo for the record, ID card and report card. Served only through the SIS photo route, which checks who is asking. */
    photoFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    admissionNumber: { type: String, required: true, trim: true, maxlength: 64 },
    firstName: { type: String, required: true, trim: true, maxlength: 120 },
    middleName: { type: String, default: '', trim: true, maxlength: 120 },
    lastName: { type: String, default: '', trim: true, maxlength: 120 },
    /** Name in a regional script, as printed on certificates. */
    nameRegional: { type: String, default: '', trim: true, maxlength: 300 },
    dateOfBirth: { type: Date, default: null, validate: birthDateField },
    gender: { type: String, enum: GENDERS, default: 'undisclosed' },
    socialCategory: { type: String, enum: SOCIAL_CATEGORIES, default: 'undisclosed' },
    bloodGroup: { type: String, default: '', trim: true, maxlength: 8 },
    status: { type: String, enum: STUDENT_STATUSES, default: 'enrolled' },
    admissionDate: { type: Date, default: null },
    leftDate: { type: Date, default: null },
    /** Class or year, e.g. "8" or "BSc Year 1". */
    classLevel: { type: String, default: '', trim: true, maxlength: 64 },
    section: { type: String, default: '', trim: true, uppercase: true, maxlength: 32 },
    /** School year the class above belongs to, e.g. 2026-27. Empty on older records, where it is worked out. */
    classYear: { type: String, default: '', trim: true, maxlength: 32 },
    rollNumber: { type: String, default: '', trim: true, maxlength: 32 },
    house: { type: String, default: '', trim: true, maxlength: 64 },
    programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
    ids: {
      apaarId: { type: String, default: '', trim: true, match: [/^(\d{12})?$/, 'APAAR ID must be 12 digits'] },
      apaarStatus: { type: String, enum: APAAR_STATUSES, default: 'not_started' },
      pen: { type: String, default: '', trim: true, match: [/^(\d{6,20})?$/, 'PEN must be digits'] },
      /** Only the last four digits of Aadhaar are ever stored. */
      aadhaarLast4: { type: String, default: '', trim: true, match: [/^(\d{4})?$/, 'Store only the last 4 Aadhaar digits'] },
      boardRegistrationNumber: { type: String, default: '', trim: true, maxlength: 64 },
      /** Why APAAR is pending, refused or could not be generated (NOGEN reason from the portal). */
      apaarNote: { type: String, default: '', trim: true, maxlength: 300 },
      apaarUpdatedAt: { type: Date, default: null },
    },
    /** Extra details the government returns (UDISE+ SDMS, board registration) ask for. All optional. */
    govt: {
      motherTongue: { type: String, default: '', trim: true, maxlength: 60 },
      religion: { type: String, default: '', trim: true, maxlength: 60 },
      minority: { type: Boolean, default: false },
      bpl: { type: Boolean, default: false },
      aay: { type: Boolean, default: false },
      cwsn: { type: Boolean, default: false },
      disabilityType: { type: String, default: '', trim: true, maxlength: 120 },
      nationality: { type: String, default: 'Indian', trim: true, maxlength: 60 },
      medium: { type: String, default: '', trim: true, maxlength: 60 },
      /** Subjects with board codes, for CBSE registration and LOC (e.g. 041 Mathematics Standard). */
      boardSubjects: { type: [{ _id: false, code: { type: String, trim: true, maxlength: 10 }, name: { type: String, trim: true, maxlength: 120 } }], default: [] },
    },
    /** College students: current semester, batch (year of joining) and university enrolment number. */
    college: {
      semester: { type: Number, default: 0, min: 0, max: 12 },
      batch: { type: String, default: '', trim: true, maxlength: 20 },
      universityEnrollmentNumber: { type: String, default: '', trim: true, maxlength: 40 },
    },
    contact: {
      phone: { type: String, default: '', trim: true, maxlength: 20, validate: phoneField },
      email: { type: String, default: '', trim: true, lowercase: true, maxlength: 200, validate: emailField },
    },
    address: { type: addressSchema, default: () => ({}) },
    /** Restricted: returned only to School admin and Office staff. */
    medical: {
      allergies: { type: String, default: '', trim: true, maxlength: 2000 },
      conditions: { type: String, default: '', trim: true, maxlength: 2000 },
      emergencyNotes: { type: String, default: '', trim: true, maxlength: 2000 },
    },
    previousSchool: { type: String, default: '', trim: true, maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

studentRecordSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
studentRecordSchema.index({ rootAccountId: 1, admissionNumber: 1 }, { unique: true });
studentRecordSchema.index(
  { rootAccountId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
studentRecordSchema.index({ rootAccountId: 1, status: 1, classLevel: 1, section: 1 });
studentRecordSchema.index({ rootAccountId: 1, lastName: 1, firstName: 1 });

studentRecordSchema.statics.STUDENT_STATUSES = STUDENT_STATUSES;
studentRecordSchema.statics.GENDERS = GENDERS;
studentRecordSchema.statics.SOCIAL_CATEGORIES = SOCIAL_CATEGORIES;
studentRecordSchema.statics.APAAR_STATUSES = APAAR_STATUSES;

module.exports = mongoose.model('StudentRecord', studentRecordSchema);
