const mongoose = require('mongoose');

/** A phone with the MySl8te app, signed in as `user`. One row per phone: signing in as someone else moves it. */
const pushDeviceSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, maxlength: 400 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    platform: { type: String, enum: ['ios'], required: true },
    /** True for builds installed from Xcode, which Apple serves from its test push service. */
    sandbox: { type: Boolean, default: false },
    /** Refreshed each time the app opens. A phone not seen for 90 days is forgotten. */
    lastSeenAt: { type: Date, default: Date.now, expires: 90 * 24 * 60 * 60 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PushDevice', pushDeviceSchema);
