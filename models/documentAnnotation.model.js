const mongoose = require('mongoose');
const { tenantScopePlugin } = require('./plugins/tenantScope.plugin');

/**
 * Attempt-scoped document marks for DocViewer.
 * Phase 0/1: schema stub only — annotation CRUD ships in Phase 2+.
 */
const annotationCommentSchema = new mongoose.Schema(
  {
    uuid: { type: String, required: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const documentAnnotationSchema = new mongoose.Schema(
  {
    uuid: { type: String, required: true, index: true },
    /** Optional — null for harness / non-submission file marks */
    submission: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission',
      default: null,
      index: true,
    },
    attempt: { type: Number, required: true, min: 1, default: 1 },
    fileAsset: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FileAsset',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['point', 'highlight', 'freetext', 'strikeout', 'draw', 'area'],
      required: true,
    },
    page: { type: Number, required: true, min: 1, default: 1 },
    color: { type: String, default: 'Red' },
    geometry: { type: mongoose.Schema.Types.Mixed, default: {} },
    text: { type: String, default: '' },
    comments: { type: [annotationCommentSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

documentAnnotationSchema.index(
  { fileAsset: 1, submission: 1, attempt: 1, uuid: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);

/** List/sort path used by DocViewer annotation.service under concurrent load. */
documentAnnotationSchema.index({
  fileAsset: 1,
  submission: 1,
  attempt: 1,
  deletedAt: 1,
  createdAt: 1,
});

documentAnnotationSchema.plugin(tenantScopePlugin);

module.exports = mongoose.model('DocumentAnnotation', documentAnnotationSchema);
