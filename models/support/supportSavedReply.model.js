const mongoose = require('mongoose');

/** An answer a desk uses again and again. `rootAccountId: null` belongs to MySl8te. */
const supportSavedReplySchema = new mongoose.Schema(
  {
    rootAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    body: { type: String, required: true, maxlength: 5000 },
    uses: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);
supportSavedReplySchema.index({ rootAccountId: 1, title: 1 });

module.exports = mongoose.model('SupportSavedReply', supportSavedReplySchema);
