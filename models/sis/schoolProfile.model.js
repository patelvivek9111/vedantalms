const mongoose = require('mongoose');
const { emailField, phoneField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * The school's own official details: codes for government returns and the letterhead
 * for certificates. One per school.
 */
const schoolProfileSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true, maxlength: 200 },
    nameRegional: { type: String, default: '', trim: true, maxlength: 300 },
    address: { type: String, default: '', trim: true, maxlength: 500 },
    district: { type: String, default: '', trim: true, maxlength: 120 },
    block: { type: String, default: '', trim: true, maxlength: 120 },
    state: { type: String, default: '', trim: true, maxlength: 120 },
    pincode: { type: String, default: '', trim: true, maxlength: 12, match: [/^(\d{3} ?\d{3})?$/, 'A PIN code is 6 digits'] },
    phone: { type: String, default: '', trim: true, maxlength: 40, validate: phoneField },
    email: { type: String, default: '', trim: true, lowercase: true, maxlength: 200, validate: emailField },
    website: { type: String, default: '', trim: true, maxlength: 200 },
    udiseCode: { type: String, default: '', trim: true, match: [/^(\d{11})?$/, 'The UDISE+ code is 11 digits'] },
    board: { type: String, enum: ['cbse', 'icse', 'state', 'other'], default: 'cbse' },
    affiliationNumber: { type: String, default: '', trim: true, maxlength: 20 },
    schoolCode: { type: String, default: '', trim: true, maxlength: 20 },
    management: { type: String, default: '', trim: true, maxlength: 80 },
    recognitionNumber: { type: String, default: '', trim: true, maxlength: 80 },
    principalName: { type: String, default: '', trim: true, maxlength: 120 },
    /** Small image as a data: URL, used on certificates. */
    logo: { type: String, default: '', maxlength: 300000 },
    /** Staff (teacher or Office logins) who may read counselling notes. Set by the school admin. */
    counsellorIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    /** Staff who record sick-room visits, besides the Office. */
    nurseIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    /** Staff who run the library, besides the Office. */
    librarianIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    /** Hostel wardens, besides the Office. */
    wardenIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    library: {
      loanDays: { type: Number, default: 14, min: 1, max: 120 },
      maxLoans: { type: Number, default: 2, min: 1, max: 20 },
      staffMaxLoans: { type: Number, default: 5, min: 1, max: 50 },
      /** Fine for each late day, in paise. */
      finePerDay: { type: Number, default: 100, min: 0 },
      maxRenewals: { type: Number, default: 2, min: 0, max: 10 },
    },
  },
  { timestamps: true }
);

schoolProfileSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
schoolProfileSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('SchoolProfile', schoolProfileSchema);
