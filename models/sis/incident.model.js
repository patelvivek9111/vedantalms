const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const INCIDENT_KINDS = ['concern', 'merit'];
const INCIDENT_CATEGORIES = [
  // concerns
  'late', 'uniform', 'homework', 'disruption', 'misconduct', 'bullying', 'fighting', 'damage', 'cheating', 'mobile_phone', 'substance', 'other',
  // merits
  'helping', 'leadership', 'achievement', 'improvement', 'kindness',
];
const SEVERITIES = ['minor', 'major', 'serious'];
const ACTIONS = ['none', 'warning', 'parent_called', 'parent_meeting', 'detention', 'suspension', 'counselling', 'apology', 'other'];

/**
 * A discipline incident or a merit, about one or more students. Any teacher can report one;
 * parents see it at once and acknowledge it. That closes a merit or a minor or major concern;
 * a serious one also needs the Office to choose an action. When a student's parents have no
 * login, the reporter closes a minor or major concern and the Office closes a serious one.
 * If a parent with a login never answers, the admin can close a serious one by giving a reason.
 * Older records may still be unshared.
 */
const incidentSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: INCIDENT_KINDS, default: 'concern' },
    studentIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord' }], validate: [(v) => v.length > 0 && v.length <= 40, 'Choose 1 to 40 students'] },
    date: { type: Date, required: true },
    category: { type: String, enum: INCIDENT_CATEGORIES, required: true },
    severity: { type: String, enum: SEVERITIES, default: 'minor' },
    place: { type: String, default: '', trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    /** Photos or papers sent with the report. Served only through the welfare and parent routes. */
    attachments: {
      type: [
        {
          _id: false,
          fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', required: true },
          name: { type: String, required: true, maxlength: 255 },
          size: { type: Number, default: 0 },
          mimeType: { type: String, default: '' },
        },
      ],
      default: [],
    },
    action: { type: String, enum: ACTIONS, default: 'none' },
    actionNote: { type: String, default: '', trim: true, maxlength: 2000 },
    suspensionDays: { type: Number, default: 0, min: 0, max: 30 },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    shareWithParent: { type: Boolean, default: false },
    parentNotifiedAt: { type: Date, default: null },
    /** One per student: either parent may acknowledge. */
    acknowledgements: {
      type: [
        {
          _id: false,
          studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
          guardianId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guardian', required: true },
          at: { type: Date, required: true },
        },
      ],
      default: [],
    },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    /** Why the admin closed a serious concern before the parent acknowledged it. Staff only. */
    closeReason: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

incidentSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
incidentSchema.index({ rootAccountId: 1, studentIds: 1, date: -1 });
incidentSchema.index({ rootAccountId: 1, status: 1, date: -1 });
incidentSchema.index({ rootAccountId: 1, reportedBy: 1, date: -1 });

module.exports = mongoose.model('Incident', incidentSchema);
Object.assign(module.exports, { INCIDENT_KINDS, INCIDENT_CATEGORIES, SEVERITIES, ACTIONS });
