const mongoose = require('mongoose');
const { courseChildTenantPlugin } = require('./plugins/courseChildTenant.plugin');

const assignmentSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    required: true
  },
  module: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Module',
    required: function() {
      return !this.isGroupAssignment;
    }
  },
  availableFrom: {
    type: Date,
    required: true
  },
  dueDate: {
    type: Date,
    required: true
  },
  /** Canvas "Until" / lock at — when set, overrides due-based auto-lock. */
  lockAt: {
    type: Date,
    default: null
  },
  lockAfterDue: {
    type: Boolean,
    default: true
  },
  /** Manual teacher lock (independent of schedule dates). */
  locked: {
    type: Boolean,
    default: false
  },
  attachments: [{
    type: String // Legacy URL paths — prefer fileAssets
  }],
  fileAssets: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FileAsset',
  }],
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  questions: [
    {
      id: String,
      type: { type: String, enum: ['text', 'multiple-choice', 'matching'], required: true },
      text: String,
      points: Number,
      options: [
        {
          text: String,
          isCorrect: Boolean
        }
      ],
      // For matching questions
      leftItems: [
        {
          id: String,
          text: String
        }
      ],
      rightItems: [
        {
          id: String,
          text: String,
          isCorrect: Boolean // for possible future use
        }
      ]
    }
  ],
  published: {
    type: Boolean,
    default: false
  },
  isGroupAssignment: {
    type: Boolean,
    default: false
  },
  groupSet: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'GroupSet',
    required: function() {
      return this.isGroupAssignment;
    }
  },
  group: {
    type: String,
    required: false
  },
  groupId: {
    type: String,
    required: false
  },
  isGradedQuiz: {
    type: Boolean,
    default: false
  },
  quizSubmissionMode: {
    type: String,
    enum: ['online', 'paper_upload'],
    default: 'online'
  },
  isTimedQuiz: {
    type: Boolean,
    default: false
  },
  quizTimeLimit: {
    type: Number,
    min: 1,
    max: 480,
    required: function() {
      return this.isTimedQuiz;
    }
  },
  allowStudentUploads: {
    type: Boolean,
    default: false
  },
  /** Student marks an instructor-provided course file in DocViewer, then submits. */
  isStudentAnnotation: {
    type: Boolean,
    default: false,
  },
  /** Required when isStudentAnnotation — FileAsset students annotate. */
  annotatableAttachmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FileAsset',
    default: null,
  },
  displayMode: {
    type: String,
    enum: ['single', 'scrollable'],
    default: 'single'
  },
  showCorrectAnswers: {
    type: Boolean,
    default: false
  },
  showStudentAnswers: {
    type: Boolean,
    default: false
  },
  gradeReleaseMode: {
    type: String,
    enum: ['immediate', 'manual', 'on_grade'],
    default: 'immediate'
  },
  defaultGradeHidden: {
    type: Boolean,
    default: false
  },
  isOfflineAssignment: {
    type: Boolean,
    default: false
  },
  totalPoints: {
    type: Number,
    min: 0,
    default: 0
  },
  /** Optional Canvas-style rubric (Phase 1: definition + student view; Phase 2: SpeedGrader). */
  rubricId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Rubric',
    default: null,
  },
  /** Frozen copy of rubric at attach time so bank edits do not rewrite past assignments. */
  rubric: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined,
  },
  useRubricForGrading: {
    type: Boolean,
    default: false,
  },
  isExtraCredit: {
    type: Boolean,
    default: false
  },
  bonusPoints: {
    type: Number,
    min: 0,
    default: 0
  },
  gradingPeriodId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CourseGradingPeriod',
    default: null,
  },
  /**
   * Canvas-style Peer Review (CAP-026).
   * All defaults false/off so existing assignments are unchanged.
   */
  peerReviews: {
    type: Boolean,
    default: false,
  },
  automaticPeerReviews: {
    type: Boolean,
    default: false,
  },
  peerReviewCount: {
    type: Number,
    min: 1,
    max: 50,
    default: 1,
  },
  anonymousPeerReviews: {
    type: Boolean,
    default: false,
  },
  intraGroupPeerReviews: {
    type: Boolean,
    default: false,
  },
  /** When set with automaticPeerReviews, allocator waits until this time (else uses dueDate). */
  peerReviewsAssignAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true
});

assignmentSchema.index({ module: 1, published: 1, dueDate: 1 });
assignmentSchema.index({ isGroupAssignment: 1, groupSet: 1, dueDate: 1 });

const { portabilityMetadataPlugin } = require('./plugins/portabilityMetadata.plugin');
assignmentSchema.plugin(portabilityMetadataPlugin);

assignmentSchema.plugin(courseChildTenantPlugin, { modulePath: 'module' });

module.exports = mongoose.models.Assignment || mongoose.model('Assignment', assignmentSchema); 