const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** A reusable circular: holiday notice, PTM invite, fee reminder and so on. */
const messageTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    category: { type: String, enum: ['general', 'event', 'holiday', 'exam', 'fees', 'urgent'], default: 'general' },
    /** Approved DLT template id, once the school registers SMS templates. */
    dltTemplateId: { type: String, default: '', trim: true, maxlength: 64 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

messageTemplateSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
messageTemplateSchema.index({ rootAccountId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('MessageTemplate', messageTemplateSchema);
