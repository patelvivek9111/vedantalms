const mongoose = require('mongoose');

/** "Did this answer your question?" on a guide. `voter` keeps one answer per person or browser. */
const helpFeedbackSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, maxlength: 100 },
    helpful: { type: Boolean, required: true },
    comment: { type: String, default: '', trim: true, maxlength: 1000 },
    voter: { type: String, required: true, maxlength: 80 },
  },
  { timestamps: true }
);
helpFeedbackSchema.index({ slug: 1, voter: 1 }, { unique: true });

module.exports = mongoose.model('HelpFeedback', helpFeedbackSchema);
