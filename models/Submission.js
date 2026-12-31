const mongoose = require('mongoose');
const { courseChildTenantPlugin } = require('./plugins/courseChildTenant.plugin');

const submissionSchema = new mongoose.Schema({
  assignment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Assignment',
    required: true
  },
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    required: false
  },
  submittedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  answers: {
    type: Map,
    of: String,
    default: {}
  },
  submittedAt: {
    type: Date,
    default: Date.now
  },
  lastSubmitIdempotencyKey: {
    type: String,
  },
  autoGradeExecutedAt: {
    type: Date,
  },
  autoGradeRunKey: {
    type: String,
  },
  attemptStartedAt: {
    type: Date
  },
  attemptDeadlineAt: {
    type: Date
  },
  attemptStatus: {
    type: String,
    enum: ['not_started', 'in_progress', 'submitted', 'expired'],
    default: 'not_started'
  },
  lastHeartbeatAt: {
    type: Date
  },
  grade: {
    type: Number,
    min: 0,
    // Note: This field stores points earned, not percentage
  },
  feedback: {
    type: String
  },
  questionGrades: {
    type: Map,
    of: Number,
    default: {}
  },
  // Auto-grading fields
  autoGraded: {
    type: Boolean,
    default: false
  },
  autoGrade: {
    type: Number,
    min: 0,
    // Note: This field stores points earned, not percentage
  },
  autoQuestionGrades: {
    type: Map,
    of: Number,
    default: {}
  },
  teacherApproved: {
    type: Boolean,
    default: false
  },
  gradesReleasedAt: {
    type: Date
  },
  gradeHidden: {
    type: Boolean,
    default: false
  },
  feedbackReleasedAt: {
    type: Date
  },
  releaseRevision: {
    type: Number,
    default: 0,
  },
  lastReleaseIdempotencyKey: {
    type: String,
  },
  finalGrade: {
    type: Number,
    min: 0,
    // Note: This field stores points earned, not percentage
  },
  gradedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  gradedAt: {
    type: Date
  },
  /**
   * Canvas-style rubric scoring (Phase 2).
   * When useRubricForGrading on the assignment, score drives grade/finalGrade.
   */
  rubricAssessment: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined,
  },
  submissionText: {
    type: String
  },
  files: [{
    type: String
  }],
  fileAssets: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FileAsset',
  }],
  /** DocViewer attempt scope for student_annotation (and grading feedback). */
  annotationAttempt: {
    type: Number,
    min: 1,
    default: 1,
  },
  /** A second try the student has started but not handed in. What they handed in before stays the submission. */
  annotationDraftAttempt: {
    type: Number,
    min: 2,
    default: null,
  },
  submissionKind: {
    type: String,
    enum: ['standard', 'student_annotation'],
    default: 'standard',
  },
  teacherFeedbackFiles: [{
    type: String
  }],
  teacherFeedbackFileAssets: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FileAsset',
  }],
  memberGrades: [{
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    grade: {
      type: Number,
      min: 0,
      max: 100
    },
    excused: {
      type: Boolean,
      default: false
    },
    feedback: {
      type: String
    },
    gradedAt: {
      type: Date,
      default: Date.now
    },
    gradedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  }],
  useIndividualGrades: {
    type: Boolean,
    default: false
  },
  showCorrectAnswers: {
    type: Boolean,
    default: false
  },
  showStudentAnswers: {
    type: Boolean,
    default: false
  },
  isManualGrade: {
    type: Boolean,
    default: false
  },
  excused: {
    type: Boolean,
    default: false
  },
  gradingPolicyVersion: {
    type: Number,
  },
  gradingPolicyHash: {
    type: String,
  },
  gradingPolicySnapshot: {
    type: mongoose.Schema.Types.Mixed,
  },
  gradingEngineVersion: {
    type: String,
  },
}, {
  timestamps: true
});

// Compound index to ensure one submission per student per assignment for individual assignments
// and one submission per group per assignment for group assignments
submissionSchema.index(
  { assignment: 1, student: 1, group: 1 },
  { 
    unique: true,
    // Use `group: null` so this works across Mongo-compatible providers that
    // do not support `$exists: false` in partial index expressions.
    partialFilterExpression: { group: null }
  }
);

// Add a compound index for group submissions
submissionSchema.index(
  { assignment: 1, group: 1 },
  { 
    sparse: true
  }
);

submissionSchema.index({ assignment: 1, submittedAt: -1 });
submissionSchema.index({ student: 1, submittedAt: -1 });
submissionSchema.index({ group: 1, submittedAt: -1 });
submissionSchema.index({ attemptStatus: 1, attemptDeadlineAt: 1 });
submissionSchema.index({ assignment: 1, student: 1, lastSubmitIdempotencyKey: 1 });
submissionSchema.index({ assignment: 1, group: 1, lastSubmitIdempotencyKey: 1 });

// Mongoose 8 Map fields (answers, questionGrades, autoQuestionGrades) serialize to {}
// unless flattenMaps is enabled — safety net for any res.json(doc) path.
submissionSchema.set('toObject', { flattenMaps: true });
submissionSchema.set('toJSON', { flattenMaps: true });

const { portabilityMetadataPlugin } = require('./plugins/portabilityMetadata.plugin');
submissionSchema.plugin(portabilityMetadataPlugin);

submissionSchema.plugin(courseChildTenantPlugin, { modulePath: 'assignment' });

module.exports = mongoose.models.Submission || mongoose.model('Submission', submissionSchema); 