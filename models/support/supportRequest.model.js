const mongoose = require('mongoose');

const TOPICS = Object.freeze(['sign-in', 'courses', 'grades', 'office', 'fees', 'parents', 'files', 'account', 'other']);
const STATUSES = Object.freeze(['open', 'waiting', 'solved']);
const LEVELS = Object.freeze(['school', 'platform']);
const IMPACTS = Object.freeze(['question', 'blocked', 'many']);
const MAX_MESSAGES = 300;

const messageSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    authorName: { type: String, default: '', maxlength: 160 },
    from: { type: String, enum: ['requester', 'school', 'platform', 'system'], required: true },
    body: { type: String, required: true, maxlength: 5000 },
    /** Staff note. Never sent to the person who asked. */
    internal: { type: Boolean, default: false },
    files: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset' }],
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

/**
 * A request for help. `level` says whose desk it is on: the school's own, or MySl8te's.
 *
 * The tenantScope plugin is left out on purpose: it treats a missing rootAccountId as visible to
 * every school, and requests from signed-out people can have none. Every query names its school.
 */
const supportRequestSchema = new mongoose.Schema(
  {
    number: { type: Number, required: true, unique: true },
    rootAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requesterRole: { type: String, default: '' },
    /** Someone who was not signed in. Their name and email are unchecked. */
    guest: {
      name: { type: String, trim: true, maxlength: 120 },
      email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    },
    topic: { type: String, enum: TOPICS, required: true },
    impact: { type: String, enum: IMPACTS, default: 'question' },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    status: { type: String, enum: STATUSES, default: 'open' },
    level: { type: String, enum: LEVELS, required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    messages: { type: [messageSchema], default: [] },
    context: {
      page: { type: String, default: '', maxlength: 300 },
      browser: { type: String, default: '', maxlength: 300 },
      screen: { type: String, default: '', maxlength: 40 },
    },
    escalatedAt: { type: Date, default: null },
    solvedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

supportRequestSchema.index({ rootAccountId: 1, status: 1, lastActivityAt: -1 });
supportRequestSchema.index({ requester: 1, lastActivityAt: -1 });
supportRequestSchema.index({ level: 1, status: 1, lastActivityAt: -1 });

module.exports = mongoose.model('SupportRequest', supportRequestSchema);
Object.assign(module.exports, { TOPICS, STATUSES, LEVELS, IMPACTS, MAX_MESSAGES });
