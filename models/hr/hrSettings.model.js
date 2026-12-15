const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/** One per school: leave types, working week, holidays, appraisal criteria and documents to collect. */
const hrSettingsSchema = new mongoose.Schema(
  {
    leaveTypes: {
      type: [new mongoose.Schema({ code: { type: String, required: true, uppercase: true, maxlength: 8 }, name: { type: String, required: true, maxlength: 60 }, daysPerYear: { type: Number, default: 0, min: 0, max: 366 }, paid: { type: Boolean, default: true }, active: { type: Boolean, default: true } }, { _id: false })],
      default: () => [
        { code: 'CL', name: 'Casual leave', daysPerYear: 12, paid: true },
        { code: 'SL', name: 'Sick leave', daysPerYear: 10, paid: true },
        { code: 'EL', name: 'Earned leave', daysPerYear: 15, paid: true },
        { code: 'ML', name: 'Maternity leave', daysPerYear: 182, paid: true },
        { code: 'LOP', name: 'Leave without pay', daysPerYear: 0, paid: false },
      ],
    },
    /** 0 = Sunday. Saturdays are often half or alternate; schools edit this. */
    weeklyOff: { type: [Number], default: [0] },
    holidays: { type: [new mongoose.Schema({ date: Date, name: { type: String, maxlength: 120 } }, { _id: false })], default: [] },
    appraisalCriteria: {
      type: [new mongoose.Schema({ name: { type: String, required: true, maxlength: 120 }, weight: { type: Number, required: true, min: 1, max: 100 } }, { _id: false })],
      default: () => [
        { name: 'Subject knowledge and teaching', weight: 30 },
        { name: 'Student results and progress', weight: 25 },
        { name: 'Classroom management', weight: 15 },
        { name: 'Punctuality and attendance', weight: 10 },
        { name: 'Teamwork and school duties', weight: 10 },
        { name: 'Parent communication', weight: 10 },
      ],
    },
    documentTypes: { type: [String], default: () => ['Appointment letter', 'ID proof', 'PAN card', 'Degree certificates', 'Experience letters', 'Police verification', 'Photo'] },
  },
  { timestamps: true }
);

hrSettingsSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
hrSettingsSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('HrSettings', hrSettingsSchema);
