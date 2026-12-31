const mongoose = require('mongoose');
const { birthDateField, dateField, emailField, phoneField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One person who works at the school, teaching or not, whether or not they sign in. */
const docSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: ['pending', 'received', 'verified'], default: 'pending' },
    note: { type: String, default: '', trim: true, maxlength: 300 },
    fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const staffRecordSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    employeeCode: { type: String, required: true, trim: true, maxlength: 32 },
    firstName: { type: String, required: true, trim: true, maxlength: 120 },
    lastName: { type: String, default: '', trim: true, maxlength: 120 },
    gender: { type: String, enum: ['female', 'male', 'other', 'undisclosed'], default: 'undisclosed' },
    dateOfBirth: { type: Date, default: null, validate: birthDateField },
    phone: { type: String, default: '', trim: true, maxlength: 20, validate: phoneField },
    email: { type: String, default: '', trim: true, lowercase: true, maxlength: 200, validate: emailField },
    designation: { type: String, default: '', trim: true, maxlength: 120 },
    department: { type: String, default: '', trim: true, maxlength: 120 },
    staffType: { type: String, enum: ['teaching', 'non_teaching'], default: 'teaching' },
    employment: { type: String, enum: ['permanent', 'probation', 'contract', 'part_time', 'visiting'], default: 'permanent' },
    joiningDate: { type: Date, default: null, validate: dateField },
    leavingDate: { type: Date, default: null, validate: dateField },
    leavingReason: { type: String, default: '', trim: true, maxlength: 300 },
    status: { type: String, enum: ['active', 'left'], default: 'active' },
    qualifications: { type: String, default: '', trim: true, maxlength: 500 },
    experienceYears: { type: Number, default: 0, min: 0, max: 60 },
    address: { type: String, default: '', trim: true, maxlength: 500 },
    emergencyContact: { name: { type: String, default: '', maxlength: 120 }, phone: { type: String, default: '', maxlength: 20, validate: phoneField } },
    /** Statutory and bank details: the admin and the accountant only. */
    ids: {
      pan: { type: String, default: '', trim: true, uppercase: true, match: [/^([A-Z]{5}\d{4}[A-Z])?$/, 'PAN looks like ABCDE1234F'] },
      aadhaarLast4: { type: String, default: '', match: [/^(\d{4})?$/, 'Store only the last 4 Aadhaar digits'] },
      uan: { type: String, default: '', match: [/^(\d{12})?$/, 'UAN is 12 digits'] },
      esiNumber: { type: String, default: '', match: [/^(\d{10,17})?$/, 'ESI number is 10 to 17 digits'] },
    },
    bank: {
      accountName: { type: String, default: '', trim: true, maxlength: 120 },
      accountNumber: { type: String, default: '', trim: true, match: [/^(\d{6,20})?$/, 'Account number is 6 to 20 digits'] },
      ifsc: { type: String, default: '', trim: true, uppercase: true, match: [/^([A-Z]{4}0[A-Z0-9]{6})?$/, 'IFSC looks like SBIN0001234'] },
      bankName: { type: String, default: '', trim: true, maxlength: 120 },
    },
    documents: { type: [docSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

staffRecordSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
staffRecordSchema.index({ rootAccountId: 1, employeeCode: 1 }, { unique: true });
staffRecordSchema.index({ rootAccountId: 1, userId: 1 }, { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } });
staffRecordSchema.index({ rootAccountId: 1, status: 1, firstName: 1 });

module.exports = mongoose.model('StaffRecord', staffRecordSchema);
