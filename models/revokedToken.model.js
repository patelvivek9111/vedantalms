const mongoose = require('mongoose');

/**
 * Login tokens that were signed out before they expired.
 * Only a SHA-256 hash of the token is stored, never the token itself.
 * MongoDB's TTL monitor removes each entry once the token would have expired anyway.
 */
const revokedTokenSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reason: {
      type: String,
      enum: ['logout', 'logout_all'],
      default: 'logout',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: { createdAt: 'revokedAt', updatedAt: false } }
);

revokedTokenSchema.index({ tokenHash: 1 }, { unique: true });
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.RevokedToken || mongoose.model('RevokedToken', revokedTokenSchema);
