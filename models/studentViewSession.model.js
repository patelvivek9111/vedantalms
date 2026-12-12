const mongoose = require('mongoose');
const { tenantScopePlugin } = require('./plugins/tenantScope.plugin');

/**
 * Course-scoped Instructor Student View session (Canvas CAP-009).
 * One active session per instructor per course.
 */
const studentViewSessionSchema = new mongoose.Schema(
  {
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
      index: true,
    },
    instructorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    testStudentUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    enteredAt: {
      type: Date,
      default: Date.now,
    },
    leftAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

studentViewSessionSchema.plugin(tenantScopePlugin);

studentViewSessionSchema.index(
  { rootAccountId: 1, courseId: 1, instructorUserId: 1, active: 1 }
);

module.exports = mongoose.model('StudentViewSession', studentViewSessionSchema);
