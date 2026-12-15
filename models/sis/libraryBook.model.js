const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const copySchema = new mongoose.Schema({
  accession: { type: String, required: true, trim: true, maxlength: 30 },
  shelf: { type: String, default: '', trim: true, maxlength: 40 },
  status: { type: String, enum: ['available', 'issued', 'lost', 'withdrawn'], default: 'available' },
  addedAt: { type: Date, default: Date.now },
});

/** A title in the library catalogue, with each physical copy and its accession number. */
const libraryBookSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 300 },
    authors: { type: String, default: '', trim: true, maxlength: 300 },
    isbn: { type: String, default: '', trim: true, maxlength: 20 },
    publisher: { type: String, default: '', trim: true, maxlength: 200 },
    year: { type: Number, default: null, min: 1000, max: 3000 },
    subject: { type: String, default: '', trim: true, maxlength: 120 },
    language: { type: String, default: '', trim: true, maxlength: 40 },
    /** Replacement price in paise, charged when a copy is lost. */
    price: { type: Number, default: 0, min: 0 },
    copies: { type: [copySchema], default: [] },
  },
  { timestamps: true }
);
libraryBookSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
libraryBookSchema.index({ rootAccountId: 1, title: 1 });
libraryBookSchema.index({ rootAccountId: 1, isbn: 1 });
libraryBookSchema.index({ rootAccountId: 1, 'copies.accession': 1 }, { unique: true, partialFilterExpression: { 'copies.accession': { $type: 'string' } } });
module.exports = mongoose.model('LibraryBook', libraryBookSchema);
