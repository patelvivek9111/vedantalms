const mongoose = require('mongoose');
const { emailField, phoneField } = require('../../utils/fieldChecks');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A parent or guardian. May have a Parent login (`userId`), and may look after several students. */
const guardianSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    firstName: { type: String, required: true, trim: true, maxlength: 120 },
    lastName: { type: String, default: '', trim: true, maxlength: 120 },
    phone: { type: String, default: '', trim: true, maxlength: 20, validate: phoneField },
    alternatePhone: { type: String, default: '', trim: true, maxlength: 20 },
    email: { type: String, default: '', trim: true, lowercase: true, maxlength: 200, validate: emailField },
    occupation: { type: String, default: '', trim: true, maxlength: 120 },
    preferredLanguage: { type: String, default: '', trim: true, maxlength: 32 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

guardianSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
guardianSchema.index({ rootAccountId: 1, phone: 1 });
guardianSchema.index({ rootAccountId: 1, email: 1 });
guardianSchema.index(
  { rootAccountId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);

module.exports = mongoose.model('Guardian', guardianSchema);
