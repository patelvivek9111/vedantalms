const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const DOCUMENT_TYPES = ['Birth certificate', 'Aadhaar card', 'Transfer certificate', 'Previous report card', 'Caste certificate', 'Income certificate', 'Medical certificate', 'Disability certificate', 'Address proof', 'Parent ID proof', 'Other'];

/** A paper the school keeps for a student: whether it was received and checked, and the scanned copy if there is one. */
const studentDocumentSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    type: { type: String, enum: DOCUMENT_TYPES, required: true },
    label: { type: String, default: '', trim: true, maxlength: 120 },
    status: { type: String, enum: ['pending', 'received', 'verified'], default: 'received' },
    note: { type: String, default: '', trim: true, maxlength: 300 },
    fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
    fileName: { type: String, default: '', maxlength: 200 },
    fileSize: { type: Number, default: 0 },
    mimeType: { type: String, default: '' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

studentDocumentSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
studentDocumentSchema.index({ rootAccountId: 1, studentId: 1, type: 1 });

const StudentDocument = mongoose.model('StudentDocument', studentDocumentSchema);
StudentDocument.DOCUMENT_TYPES = DOCUMENT_TYPES;
module.exports = StudentDocument;
