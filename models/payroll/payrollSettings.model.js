const mongoose = require('mongoose');
const { tenantScopePlugin } = require('../plugins/tenantScope.plugin');

/**
 * One per school. Amounts in paise, rates in percent. Defaults follow the rules in force
 * in December 2026 (EPF wage ceiling ₹25,000 from 17 Sep 2026, ESI ₹21,000); the school's
 * accountant can change any of them when a rule changes.
 */
const slab = new mongoose.Schema({ upTo: { type: Number, default: null }, amount: { type: Number, required: true, min: 0 }, febAmount: { type: Number, default: null } }, { _id: false });
const payrollSettingsSchema = new mongoose.Schema(
  {
    pf: {
      enabled: { type: Boolean, default: true },
      wageCeiling: { type: Number, default: 2500000 },
      capAtCeiling: { type: Boolean, default: true },
      employeeRate: { type: Number, default: 12 },
      employerRate: { type: Number, default: 12 },
      epsRate: { type: Number, default: 8.33 },
      /** Pension (EPS) wages stay capped at ₹15,000 unless EPFO revises the pension scheme. */
      epsCeiling: { type: Number, default: 1500000 },
      edliRate: { type: Number, default: 0.5 },
      adminRate: { type: Number, default: 0.5 },
    },
    esi: {
      enabled: { type: Boolean, default: true },
      wageLimit: { type: Number, default: 2100000 },
      employeeRate: { type: Number, default: 0.75 },
      employerRate: { type: Number, default: 3.25 },
      /** Employee share is not taken when average daily wage is at or below this (₹176). */
      lowWageDaily: { type: Number, default: 17600 },
    },
    pt: {
      state: { type: String, default: 'none', maxlength: 40 },
      slabs: { type: [slab], default: [] },
      /** Maharashtra-style separate slabs for women. Empty means same as above. */
      womenSlabs: { type: [slab], default: [] },
    },
    tds: { enabled: { type: Boolean, default: true } },
    employer: {
      pfCode: { type: String, default: '', maxlength: 30 },
      esiCode: { type: String, default: '', maxlength: 30 },
      tan: { type: String, default: '', uppercase: true, maxlength: 10 },
      pan: { type: String, default: '', uppercase: true, maxlength: 10 },
    },
    bank: {
      debitAccount: { type: String, default: '', maxlength: 20 },
      ifsc: { type: String, default: '', uppercase: true, maxlength: 11 },
      name: { type: String, default: '', maxlength: 120 },
    },
  },
  { timestamps: true }
);

payrollSettingsSchema.plugin(tenantScopePlugin, { optionalOnRead: false, skipDefaultIndexes: true });
payrollSettingsSchema.index({ rootAccountId: 1 }, { unique: true });

module.exports = mongoose.model('PayrollSettings', payrollSettingsSchema);
