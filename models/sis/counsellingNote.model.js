const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

const NOTE_KINDS = ['session', 'follow_up', 'parent_meeting', 'referral', 'observation'];
const CONCERNS = ['academic', 'emotional', 'family', 'peer', 'behaviour', 'career', 'health', 'safety', 'other'];

/**
 * A counsellor's private note about a student. Only the school's named counsellors can read
 * the text. The school admin sees that a note exists (date, counsellor, area) and reads the
 * text only when the counsellor shares it. Every read of the text is audited.
 */
const counsellingNoteSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentRecord', required: true },
    counsellorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: Date, required: true },
    kind: { type: String, enum: NOTE_KINDS, default: 'session' },
    concern: { type: String, enum: CONCERNS, default: 'other' },
    notes: { type: String, required: true, trim: true, maxlength: 10000 },
    plan: { type: String, default: '', trim: true, maxlength: 4000 },
    nextDate: { type: Date, default: null },
    /** A safeguarding concern: the admin is told at once and can read the note. */
    safeguarding: { type: Boolean, default: false },
    shareWithAdmin: { type: Boolean, default: false },
    referredTo: { type: String, default: '', trim: true, maxlength: 200 },
  },
  { timestamps: true }
);

counsellingNoteSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
counsellingNoteSchema.index({ rootAccountId: 1, studentId: 1, date: -1 });
counsellingNoteSchema.index({ rootAccountId: 1, nextDate: 1 });

module.exports = mongoose.model('CounsellingNote', counsellingNoteSchema);
Object.assign(module.exports, { NOTE_KINDS, CONCERNS });
