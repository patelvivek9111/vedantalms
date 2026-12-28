const mongoose = require('mongoose');

/** Who has a request open right now, so two people do not answer it at once. Rows expire by themselves. */
const supportPresenceSchema = new mongoose.Schema({
  request: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportRequest', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, default: '' },
  side: { type: String, enum: ['school', 'platform'], required: true },
  typing: { type: Boolean, default: false },
  at: { type: Date, default: Date.now, expires: 120 },
});
supportPresenceSchema.index({ request: 1, user: 1 }, { unique: true });

module.exports = mongoose.model('SupportPresence', supportPresenceSchema);
