const mongoose = require('mongoose');

const TOPICS = Object.freeze(['sign-in', 'courses', 'grades', 'office', 'fees', 'parents', 'files', 'account', 'other']);
const STATUSES = Object.freeze(['open', 'waiting', 'solved']);
const LEVELS = Object.freeze(['school', 'platform']);
const IMPACTS = Object.freeze(['question', 'blocked', 'many']);
/** Most pressing first. The position is stored as `rank` for sorting. */
const PRIORITIES = Object.freeze(['urgent', 'high', 'normal', 'low']);
const MAX_MESSAGES = 300;
const MAX_HISTORY = 500;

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

/** One change to a request, such as a new status or assignee. Only staff see these. */
const eventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    byName: { type: String, default: '', maxlength: 160 },
    side: { type: String, enum: ['school', 'platform', 'system'], required: true },
    what: { type: String, enum: ['status', 'assignee', 'priority', 'topic', 'tags', 'logged', 'merged'], required: true },
    to: { type: String, default: '', maxlength: 300 },
  },
  { _id: false }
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
    /** Kept for search, so finding a person's requests does not need the user list. */
    askerEmail: { type: String, default: '', lowercase: true, maxlength: 254 },
    /** The staff member who wrote this down for someone, such as during a phone call. */
    loggedBy: { type: String, default: '', maxlength: 160 },
    topic: { type: String, enum: TOPICS, required: true },
    impact: { type: String, enum: IMPACTS, default: 'question' },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    priority: { type: String, enum: PRIORITIES, default: 'normal' },
    rank: { type: Number, default: 2 },
    tags: { type: [{ type: String, maxlength: 30 }], default: [] },
    status: { type: String, enum: STATUSES, default: 'open' },
    level: { type: String, enum: LEVELS, required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    messages: { type: [messageSchema], default: [] },
    history: { type: [eventSchema], default: [] },
    mergedInto: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportRequest', default: null },
    context: {
      page: { type: String, default: '', maxlength: 300 },
      browser: { type: String, default: '', maxlength: 300 },
      screen: { type: String, default: '', maxlength: 40 },
    },
    /** When the person began waiting for the desk, and when a reply is due. Empty unless it is the desk's turn. */
    waitingSince: { type: Date, default: null },
    dueAt: { type: Date, default: null },
    lateTold: { type: Boolean, default: false },
    /** When a request the school has not answered goes to MySl8te by itself. Empty at MySl8te's own desk. */
    passOnAt: { type: Date, default: null },
    firstReplyDueAt: { type: Date, default: null },
    firstReplyAt: { type: Date, default: null },
    /** Working minutes from the request to the first reply. */
    firstReplyMinutes: { type: Number, default: null },
    rating: {
      good: { type: Boolean, default: null },
      comment: { type: String, default: '', maxlength: 1000 },
      at: { type: Date, default: null },
    },
    /** Lowercase words the desk search looks through. Built on save. */
    search: { type: String, default: '' },
    escalatedAt: { type: Date, default: null },
    /** How it reached MySl8te: a school sent it, or left it late. Empty for older ones and for requests that started there. */
    escalatedBy: { type: String, enum: ['', 'school', 'late'], default: '' },
    solvedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

supportRequestSchema.pre('save', function prepare() {
  this.rank = PRIORITIES.indexOf(this.priority);
  const first = this.messages[0];
  this.search = [this.number, this.subject, first?.authorName, this.guest?.email || this.askerEmail, ...this.tags, first?.body?.slice(0, 400)]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
});

supportRequestSchema.index({ rootAccountId: 1, level: 1, status: 1, dueAt: 1 });
supportRequestSchema.index({ rootAccountId: 1, lastActivityAt: -1 });
supportRequestSchema.index({ rootAccountId: 1, createdAt: -1 });
supportRequestSchema.index({ level: 1, status: 1, dueAt: 1 });
supportRequestSchema.index({ level: 1, createdAt: -1 });
supportRequestSchema.index({ status: 1, dueAt: 1, lateTold: 1 });
supportRequestSchema.index({ assignee: 1, status: 1, lastActivityAt: -1 });
supportRequestSchema.index({ 'guest.email': 1 }, { sparse: true });
supportRequestSchema.index({ requester: 1, lastActivityAt: -1 });

module.exports = mongoose.model('SupportRequest', supportRequestSchema);
Object.assign(module.exports, { TOPICS, STATUSES, LEVELS, IMPACTS, PRIORITIES, MAX_MESSAGES, MAX_HISTORY });
