const mongoose = require('mongoose');
const { courseChildTenantPlugin } = require('./plugins/courseChildTenant.plugin');

/**
 * Canvas-style peer review allocation: one reviewer (assessor) assigned to
 * assess one reviewee's submission for an assignment.
 */
const peerReviewCommentSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const peerReviewAllocationSchema = new mongoose.Schema(
  {
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Assignment',
      required: true,
      index: true,
    },
    /** Reviewer */
    assessor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    /** Reviewee (submission owner) */
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    submission: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission',
      required: true,
      index: true,
    },
    workflowState: {
      type: String,
      enum: ['assigned', 'completed'],
      default: 'assigned',
      index: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    /** Peer-only comments — never mixed with teacher Submission.feedback */
    comments: {
      type: [peerReviewCommentSchema],
      default: [],
    },
    /**
     * Optional peer rubric assessment snapshot (Phase 6).
     * Completing a required rubric can mark the allocation completed.
     */
    rubricAssessment: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

peerReviewAllocationSchema.index(
  { assignment: 1, assessor: 1, user: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: null },
  }
);

peerReviewAllocationSchema.index({
  assignment: 1,
  deletedAt: 1,
  workflowState: 1,
});

peerReviewAllocationSchema.plugin(courseChildTenantPlugin, { modulePath: 'assignment' });

module.exports =
  mongoose.models.PeerReviewAllocation ||
  mongoose.model('PeerReviewAllocation', peerReviewAllocationSchema);
