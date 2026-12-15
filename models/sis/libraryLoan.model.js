const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One copy lent to a student or a staff member. The fine is fixed when the copy comes back. */
const libraryLoanSchema = new mongoose.Schema(
  {
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: 'LibraryBook', required: true },
    copyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    accession: { type: String, required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', default: null },
    staffUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    issuedAt: { type: Date, default: Date.now },
    dueAt: { type: Date, required: true },
    returnedAt: { type: Date, default: null },
    renewals: { type: Number, default: 0 },
    lost: { type: Boolean, default: false },
    fine: { type: Number, default: 0, min: 0 },
    finePaid: { type: Boolean, default: false },
    fineWaivedReason: { type: String, default: '', trim: true, maxlength: 300 },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);
libraryLoanSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
libraryLoanSchema.index({ rootAccountId: 1, copyId: 1 }, { unique: true, partialFilterExpression: { returnedAt: null } });
libraryLoanSchema.index({ rootAccountId: 1, studentId: 1, returnedAt: 1 });
libraryLoanSchema.index({ rootAccountId: 1, returnedAt: 1, dueAt: 1 });
module.exports = mongoose.model('LibraryLoan', libraryLoanSchema);
