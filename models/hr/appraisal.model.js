const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One staff member's yearly review: self-rating, then the school admin's rating, then shared. Ratings are 1 to 5. */
const rating = { type: Number, default: null, min: 1, max: 5 };
const appraisalSchema = new mongoose.Schema(
  {
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffRecord', required: true },
    year: { type: String, required: true, maxlength: 16 },
    criteria: {
      type: [new mongoose.Schema({ name: { type: String, required: true, maxlength: 120 }, weight: { type: Number, required: true, min: 1, max: 100 }, self: rating, reviewer: rating, comment: { type: String, default: '', maxlength: 500 } }, { _id: true })],
      default: [],
    },
    selfNote: { type: String, default: '', maxlength: 2000 },
    reviewerNote: { type: String, default: '', maxlength: 2000 },
    goals: { type: String, default: '', maxlength: 2000 },
    status: { type: String, enum: ['self_review', 'with_reviewer', 'shared'], default: 'self_review' },
    score: { type: Number, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sharedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

appraisalSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
appraisalSchema.index({ rootAccountId: 1, staffId: 1, year: 1 }, { unique: true });
appraisalSchema.index({ rootAccountId: 1, year: 1, status: 1 });

module.exports = mongoose.model('Appraisal', appraisalSchema);
