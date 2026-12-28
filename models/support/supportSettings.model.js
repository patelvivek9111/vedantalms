const mongoose = require('mongoose');

/** How a school wants its own people to reach it for help. Shown on the help pages. */
const supportSettingsSchema = new mongoose.Schema(
  {
    rootAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, unique: true },
    contactName: { type: String, default: '', trim: true, maxlength: 120 },
    email: { type: String, default: '', trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, default: '', trim: true, maxlength: 40 },
    hours: { type: String, default: '', trim: true, maxlength: 160 },
    note: { type: String, default: '', trim: true, maxlength: 600 },
    links: {
      type: [{ _id: false, label: { type: String, trim: true, maxlength: 80 }, url: { type: String, trim: true, maxlength: 500 } }],
      default: [],
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SupportSettings', supportSettingsSchema);
