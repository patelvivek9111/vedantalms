const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A college student's courses for one term (semester). */
const courseRegistrationSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
    semester: { type: Number, required: true, min: 1, max: 12 },
    courses: {
      type: [
        {
          _id: false,
          offeringId: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
          courseCode: { type: String, required: true },
          title: { type: String, default: '' },
          credits: { type: Number, default: 0 },
          category: { type: String, default: '' },
          poolName: { type: String, default: '' },
          status: { type: String, enum: ['registered', 'dropped'], default: 'registered' },
          addedAt: { type: Date, default: Date.now },
          droppedAt: { type: Date, default: null },
          addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          override: { type: String, default: '' },
        },
      ],
      default: [],
    },
    status: { type: String, enum: ['draft', 'submitted', 'approved'], default: 'draft' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

courseRegistrationSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
courseRegistrationSchema.index({ rootAccountId: 1, studentId: 1, termId: 1 }, { unique: true });
courseRegistrationSchema.index({ rootAccountId: 1, termId: 1, 'courses.courseCode': 1 });

module.exports = mongoose.model('CourseRegistration', courseRegistrationSchema);
