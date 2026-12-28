const mongoose = require('mongoose');

/** How one desk works: a school's own, or MySl8te's (`rootAccountId: null`). */
const supportDeskConfigSchema = new mongoose.Schema(
  {
    rootAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, unique: true },
    timezone: { type: String, required: true },
    /** Counts every hour of every day instead of the opening hours. */
    allDay: { type: Boolean, default: false },
    /** Sunday first. */
    days: [{ _id: false, open: Boolean, from: String, to: String }],
    holidays: { type: [String], default: [] },
    /** Working minutes until a reply is due, by priority. */
    targets: { _id: false, urgent: Number, high: Number, normal: Number, low: Number },
    /** Tell the person who asked when to expect a reply. */
    showTarget: { type: Boolean, default: false },
    lateReminders: { type: Boolean, default: true },
    shareEvenly: { type: Boolean, default: false },
    topicOwners: [{ _id: false, topic: String, user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
    /** Days without an answer before a replied request is closed. 0 is never. */
    autoSolveDays: { type: Number, default: 14 },
    /** A shared inbox that hears about new requests and replies. */
    alertEmail: { type: String, default: '', trim: true, lowercase: true, maxlength: 254 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SupportDeskConfig', supportDeskConfigSchema);
