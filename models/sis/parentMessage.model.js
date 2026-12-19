const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A conversation between a parent and their child's class teacher (or the Office). */
const messageSchema = new mongoose.Schema(
  {
    from: { type: String, enum: ['parent', 'staff'], required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const parentMessageSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    guardianId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guardian', required: true },
    parentUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    /** The class teacher when the thread started; the Office can always read and reply. */
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** The course the parent chose, when the message is about a subject teacher. */
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    messages: { type: [messageSchema], default: [] },
    lastMessageAt: { type: Date, default: Date.now },
    unreadForStaff: { type: Boolean, default: true },
    unreadForParent: { type: Boolean, default: false },
    closed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

parentMessageSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
parentMessageSchema.index({ rootAccountId: 1, parentUserId: 1, lastMessageAt: -1 });
parentMessageSchema.index({ rootAccountId: 1, teacherId: 1, lastMessageAt: -1 });

module.exports = mongoose.model('ParentMessage', parentMessageSchema);
