const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const AUDIENCE_GROUPS = ['parents', 'students', 'staff'];
const CHANNELS = ['in_app', 'email', 'sms', 'whatsapp'];

/** A notice from the school to the whole school, some classes, or staff. */
const circularSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    category: { type: String, enum: ['general', 'event', 'holiday', 'exam', 'fees', 'urgent'], default: 'general' },
    scope: { type: String, enum: ['school', 'classes'], default: 'school' },
    classGroupIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup' }],
    groups: { type: [{ type: String, enum: AUDIENCE_GROUPS }], default: ['parents'] },
    channels: { type: [{ type: String, enum: CHANNELS }], default: ['in_app'] },
    status: { type: String, enum: ['draft', 'sent'], default: 'draft' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sentAt: { type: Date, default: null },
    recipientCount: { type: Number, default: 0 },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'MessageTemplate', default: null },
  },
  { timestamps: true }
);

circularSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
circularSchema.index({ rootAccountId: 1, status: 1, sentAt: -1 });

module.exports = mongoose.model('Circular', circularSchema);
module.exports.AUDIENCE_GROUPS = AUDIENCE_GROUPS;
module.exports.CHANNELS = CHANNELS;
