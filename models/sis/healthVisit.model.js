const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const OUTCOMES = ['back_to_class', 'rested', 'sent_home', 'hospital'];

/** A student's visit to the school nurse or sick room. Parents see these in the app. */
const healthVisitSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    at: { type: Date, required: true },
    complaint: { type: String, required: true, trim: true, maxlength: 500 },
    temperatureC: { type: Number, default: null, min: 30, max: 45 },
    treatment: { type: String, default: '', trim: true, maxlength: 2000 },
    medicineGiven: { type: String, default: '', trim: true, maxlength: 500 },
    outcome: { type: String, enum: OUTCOMES, default: 'back_to_class' },
    minutes: { type: Number, default: 0, min: 0, max: 600 },
    parentInformed: { type: Boolean, default: false },
    parentNotifiedAt: { type: Date, default: null },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

healthVisitSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
healthVisitSchema.index({ rootAccountId: 1, studentId: 1, at: -1 });
healthVisitSchema.index({ rootAccountId: 1, at: -1 });

module.exports = mongoose.model('HealthVisit', healthVisitSchema);
module.exports.OUTCOMES = OUTCOMES;
