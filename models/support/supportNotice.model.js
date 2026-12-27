const mongoose = require('mongoose');

const NOTICE_STATES = Object.freeze(['planned', 'investigating', 'fixing', 'resolved']);

/** A service problem or planned work, written by MySl8te and shown to everyone on the status page. */
const supportNoticeSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, required: true, trim: true, maxlength: 1500 },
    state: { type: String, enum: NOTICE_STATES, required: true },
    startsAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);
supportNoticeSchema.index({ state: 1, startsAt: -1 });

module.exports = mongoose.model('SupportNotice', supportNoticeSchema);
module.exports.NOTICE_STATES = NOTICE_STATES;
