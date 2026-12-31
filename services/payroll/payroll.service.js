/**
 * Payroll: salary structures, monthly runs, payslips, bank transfer file and statutory files.
 *
 * Who: the accountant and the school admin run payroll; only the admin locks a month
 * (after that nothing changes); staff see their own payslips once the month is locked.
 * Office staff never see pay. Bank details, PAN and UAN are copied onto each payslip
 * when it is worked out, so a locked month keeps what was true then.
 */
const mongoose = require('mongoose');
const PayrollSettings = require('../../models/payroll/payrollSettings.model');
const SalaryStructure = require('../../models/payroll/salaryStructure.model');
const PayrollRun = require('../../models/payroll/payrollRun.model');
const Payslip = require('../../models/payroll/payslip.model');
const StaffRecord = require('../../models/hr/staffRecord.model');
const SchoolProfile = require('../../models/sis/schoolProfile.model');
const Account = require('../../models/account.model');
const { monthSummary } = require('../hr/staff.service');
const st = require('./statutory');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}
function oid(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}
const role = (ctx) => permissionRole(ctx.user);
function asPayroll(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  if (!['admin', 'accountant'].includes(role(ctx))) throw httpError(403, 'Only the accountant or the school admin can see payroll');
  return oid(ctx.tenantId, 'institution');
}
const isAdmin = (ctx) => role(ctx) === 'admin';
const name = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
function audit(ctx, tenantId, entityType, entityId, action, after = {}, severity = 'info') {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}
function monthStart(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw httpError(400, 'Month is YYYY-MM');
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
}
function paise(v, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw httpError(400, `${label} must be a whole number of paise`);
  return n;
}

// ═════════ Settings ═════════

async function settingsOf(tenantId) {
  let s = await PayrollSettings.findOne({ rootAccountId: tenantId }).lean();
  if (!s) {
    try {
      s = (await PayrollSettings.create({ rootAccountId: tenantId, accountId: tenantId })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
      s = await PayrollSettings.findOne({ rootAccountId: tenantId }).lean();
    }
  }
  return s;
}

async function getSettings(ctx) {
  return { settings: await settingsOf(asPayroll(ctx)), ptPresets: Object.keys(st.PT_PRESETS) };
}

async function saveSettings(ctx, body = {}) {
  const tenantId = asPayroll(ctx);
  const cur = await settingsOf(tenantId);
  const set = {};
  const num = (v, label, max) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || (max !== undefined && n > max)) throw httpError(400, `${label} is not valid`);
    return n;
  };
  if (body.pf) {
    for (const k of ['wageCeiling', 'epsCeiling']) if (body.pf[k] !== undefined) set[`pf.${k}`] = paise(body.pf[k], k);
    for (const k of ['employeeRate', 'employerRate', 'epsRate', 'edliRate', 'adminRate']) if (body.pf[k] !== undefined) set[`pf.${k}`] = num(body.pf[k], k, 100);
    for (const k of ['enabled', 'capAtCeiling']) if (body.pf[k] !== undefined) set[`pf.${k}`] = Boolean(body.pf[k]);
  }
  if (body.esi) {
    for (const k of ['wageLimit', 'lowWageDaily']) if (body.esi[k] !== undefined) set[`esi.${k}`] = paise(body.esi[k], k);
    for (const k of ['employeeRate', 'employerRate']) if (body.esi[k] !== undefined) set[`esi.${k}`] = num(body.esi[k], k, 100);
    if (body.esi.enabled !== undefined) set['esi.enabled'] = Boolean(body.esi.enabled);
  }
  if (body.pt) {
    const cleanSlabs = (list) =>
      (Array.isArray(list) ? list : []).map((x) => ({ upTo: x.upTo === null || x.upTo === '' || x.upTo === undefined ? null : paise(x.upTo, 'slab top'), amount: paise(x.amount, 'tax'), febAmount: x.febAmount === null || x.febAmount === '' || x.febAmount === undefined ? null : paise(x.febAmount, 'February tax') }));
    if (body.pt.state !== undefined) {
      const preset = st.PT_PRESETS[body.pt.state];
      set['pt.state'] = String(body.pt.state).slice(0, 40);
      if (preset && body.pt.slabs === undefined) {
        set['pt.slabs'] = preset.slabs;
        set['pt.womenSlabs'] = preset.womenSlabs;
      }
    }
    if (body.pt.slabs !== undefined) set['pt.slabs'] = cleanSlabs(body.pt.slabs);
    if (body.pt.womenSlabs !== undefined) set['pt.womenSlabs'] = cleanSlabs(body.pt.womenSlabs);
  }
  if (body.tds?.enabled !== undefined) set['tds.enabled'] = Boolean(body.tds.enabled);
  for (const part of ['employer', 'bank']) if (body[part]) for (const [k, v] of Object.entries(body[part])) if (['pfCode', 'esiCode', 'tan', 'pan', 'debitAccount', 'ifsc', 'name'].includes(k)) set[`${part}.${k}`] = String(v || '').trim();
  const out = await PayrollSettings.findOneAndUpdate({ rootAccountId: tenantId, _id: cur._id }, { $set: set }, { returnDocument: 'after', runValidators: true }).lean();
  await audit(ctx, tenantId, 'payroll.settings', cur._id, 'payroll.settings.updated', { fields: Object.keys(set) }, 'warning');
  return out;
}

// ═════════ Salary structures ═════════

function cleanComponents(list) {
  if (!Array.isArray(list) || !list.length) throw httpError(400, 'Add at least one pay component');
  const codes = new Set();
  return list.map((c) => {
    const code = String(c.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_]{1,12}$/.test(code)) throw httpError(400, 'Component codes are up to 12 letters or digits');
    if (codes.has(code)) throw httpError(400, `Component ${code} is used twice`);
    codes.add(code);
    const kind = c.kind === 'deduction' ? 'deduction' : 'earning';
    return { code, name: String(c.name || code).slice(0, 60), kind, amount: paise(c.amount, `${code} amount`), pfWage: kind === 'earning' && Boolean(c.pfWage), esiWage: kind === 'earning' && c.esiWage !== false, prorate: c.prorate !== false };
  });
}

/** A sensible start: Basic 50%, DA 10%, HRA 20%, Conveyance and the rest Special allowance. */
function suggest(monthlyGross) {
  const g = paise(monthlyGross, 'monthly gross');
  const basic = st.rupee(g * 0.5);
  const da = st.rupee(g * 0.1);
  const hra = st.rupee(g * 0.2);
  const conv = Math.min(160000, g - basic - da - hra);
  return [
    { code: 'BASIC', name: 'Basic', kind: 'earning', amount: basic, pfWage: true },
    { code: 'DA', name: 'Dearness allowance', kind: 'earning', amount: da, pfWage: true },
    { code: 'HRA', name: 'House rent allowance', kind: 'earning', amount: hra },
    { code: 'CONV', name: 'Conveyance', kind: 'earning', amount: conv },
    { code: 'SPL', name: 'Special allowance', kind: 'earning', amount: g - basic - da - hra - conv },
  ].filter((c) => c.amount > 0);
}

function suggestFor(ctx, monthlyGross) {
  asPayroll(ctx);
  return suggest(monthlyGross);
}

async function listStructures(ctx, { staffId } = {}) {
  const tenantId = asPayroll(ctx);
  if (staffId) return SalaryStructure.find({ rootAccountId: tenantId, staffId: oid(staffId, 'staff') }).sort({ effectiveFrom: -1 }).lean();
  const templates = await SalaryStructure.find({ rootAccountId: tenantId, staffId: null }).sort({ name: 1 }).lean();
  const staff = await StaffRecord.find({ rootAccountId: tenantId, status: 'active' }).select('employeeCode firstName lastName designation').sort({ firstName: 1 }).lean();
  const current = await currentStructures(tenantId, staff.map((s) => s._id), new Date());
  return {
    templates,
    staff: staff.map((s) => {
      const c = current.get(String(s._id));
      return { staff: s, structure: c || null, monthlyGross: c ? c.components.filter((x) => x.kind === 'earning').reduce((a, x) => a + x.amount, 0) : 0 };
    }),
  };
}

async function saveStructure(ctx, body = {}) {
  const tenantId = asPayroll(ctx);
  const fields = {
    components: cleanComponents(body.components),
    pfMember: body.pfMember !== false,
    esiMember: body.esiMember !== false,
    ptApplies: body.ptApplies !== false,
    taxRegime: body.taxRegime === 'old' ? 'old' : 'new',
    declaredDeductions: body.declaredDeductions ? paise(body.declaredDeductions, 'declared deductions') : 0,
  };
  if (body.staffId) {
    const s = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(body.staffId, 'staff') }).select('_id').lean();
    if (!s) throw httpError(404, 'Staff member not found');
    const from = monthStart(String(body.effectiveFrom || '').slice(0, 7));
    const locked = await PayrollRun.findOne({ rootAccountId: tenantId, status: { $ne: 'draft' }, month: { $gte: from.toISOString().slice(0, 7) } }).lean();
    if (locked) throw httpError(409, `Payroll for ${locked.month} is locked. Pay changes start from the month after.`, 'MONTH_LOCKED');
    await SalaryStructure.deleteMany({ rootAccountId: tenantId, staffId: s._id, effectiveFrom: from });
    const doc = await SalaryStructure.create({ rootAccountId: tenantId, accountId: tenantId, staffId: s._id, effectiveFrom: from, ...fields, createdBy: ctx.actorId });
    await audit(ctx, tenantId, 'payroll.structure', doc._id, 'payroll.structure.saved', { staffId: String(s._id), from: from.toISOString().slice(0, 7), gross: fields.components.filter((c) => c.kind === 'earning').reduce((a, c) => a + c.amount, 0) }, 'warning');
    return doc.toObject();
  }
  const nm = String(body.name || '').trim();
  if (!nm) throw httpError(400, 'Name the template, like TGT or Driver');
  if (body._id) {
    const doc = await SalaryStructure.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(body._id, 'template'), staffId: null }, { $set: { name: nm.slice(0, 80), ...fields } }, { returnDocument: 'after' }).lean();
    if (!doc) throw httpError(404, 'Template not found');
    return doc;
  }
  return (await SalaryStructure.create({ rootAccountId: tenantId, accountId: tenantId, staffId: null, name: nm.slice(0, 80), ...fields, createdBy: ctx.actorId })).toObject();
}

async function currentStructures(tenantId, staffIds, at) {
  const rows = await SalaryStructure.find({ rootAccountId: tenantId, staffId: { $in: staffIds }, effectiveFrom: { $lte: at } }).sort({ effectiveFrom: -1 }).lean();
  const out = new Map();
  for (const r of rows) if (!out.has(String(r.staffId))) out.set(String(r.staffId), r);
  return out;
}

// ═════════ Working out one payslip ═════════

/** Pure: structure + days + settings → payslip numbers. */
function compute({ structure, days, settings, month, gender, adjustments = [], tdsOverride = null, monthsLeft = 12, taxPaidSoFar = 0, grossSoFar = 0, pfSoFar = 0 }) {
  const ratio = days.working > 0 ? Math.max(0, days.paid) / days.working : 1;
  const earnings = [];
  const fixedDeductions = [];
  let pfWages = 0;
  let esiWages = 0;
  let fullGross = 0;
  for (const c of structure.components) {
    const amount = c.prorate ? st.rupee(c.amount * ratio) : c.amount;
    if (c.kind === 'earning') {
      earnings.push({ code: c.code, name: c.name, full: c.amount, amount });
      fullGross += c.amount;
      if (c.pfWage) pfWages += amount;
      if (c.esiWage) esiWages += amount;
    } else fixedDeductions.push({ code: c.code, name: c.name, full: c.amount, amount });
  }
  for (const a of adjustments) {
    if (a.kind === 'earning') {
      earnings.push({ code: 'ADJ', name: a.name, full: 0, amount: a.amount });
      esiWages += a.amount;
    } else fixedDeductions.push({ code: 'ADJ', name: a.name, full: 0, amount: a.amount });
  }
  const gross = earnings.reduce((s, e) => s + e.amount, 0);
  const p = structure.pfMember ? st.pf(pfWages, settings.pf) : st.pf(0, { ...settings.pf, enabled: false });
  const e = structure.esiMember ? st.esi(fullGross, esiWages, days.paid, settings.esi) : { esiWages: 0, esiEmployee: 0, esiEmployer: 0 };
  const ptAmt = structure.ptApplies ? st.pt(gross, month, gender, settings.pt) : 0;
  // TDS: this year's tax on (salary so far + this month + the rest of the year at full pay),
  // less tax already taken, spread over the months left.
  const projected = grossSoFar + gross + fullGross * Math.max(0, monthsLeft - 1);
  const fullPfWages = structure.components.filter((c) => c.kind === 'earning' && c.pfWage).reduce((s2, c) => s2 + c.amount, 0);
  const pfYear = pfSoFar + p.pfEmployee + st.pf(fullPfWages, settings.pf).pfEmployee * Math.max(0, monthsLeft - 1);
  const t = st.annualTax(projected, { regime: structure.taxRegime, declaredDeductions: structure.declaredDeductions, employeePfYear: structure.pfMember ? pfYear : 0 });
  let tds = settings.tds.enabled ? st.rupee(Math.max(0, t.tax - taxPaidSoFar) / Math.max(1, monthsLeft)) : 0;
  if (tdsOverride !== null && tdsOverride !== undefined) tds = tdsOverride;
  const deductions = [
    ...(p.pfEmployee ? [{ code: 'PF', name: 'Provident fund', amount: p.pfEmployee }] : []),
    ...(e.esiEmployee ? [{ code: 'ESI', name: 'ESI', amount: e.esiEmployee }] : []),
    ...(ptAmt ? [{ code: 'PT', name: 'Professional tax', amount: ptAmt }] : []),
    ...(tds ? [{ code: 'TDS', name: 'Income tax (TDS)', amount: tds }] : []),
    ...fixedDeductions,
  ];
  const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
  return {
    earnings,
    deductions,
    gross,
    totalDeductions,
    net: gross - totalDeductions,
    statutory: { ...p, ...e, pt: ptAmt, tds, tdsOverride, annualTaxable: t.taxable, annualTax: t.tax, regime: structure.taxRegime },
  };
}

/** Months left in the Indian tax year (April to March), counting this one. */
function monthsLeftIn(month) {
  const m = Number(month.slice(5, 7));
  return m >= 4 ? 16 - m : 4 - m;
}
function taxYearStart(month) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return `${m >= 4 ? y : y - 1}-04`;
}

async function workOut(tenantId, run, staffIds) {
  const settings = await settingsOf(tenantId);
  const start = monthStart(run.month);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const staff = await StaffRecord.find({ rootAccountId: tenantId, _id: { $in: staffIds } }).lean();
  const structures = await currentStructures(tenantId, staff.map((s) => s._id), end);
  const days = await monthSummary(tenantId, staff.map((s) => s._id), run.month);
  const fyStart = taxYearStart(run.month);
  const earlier = await Payslip.find({ rootAccountId: tenantId, staffId: { $in: staff.map((s) => s._id) }, month: { $gte: fyStart, $lt: run.month } }).select('staffId gross statutory.tds statutory.pfEmployee').lean();
  const prior = new Map();
  for (const p of earlier) {
    const k = String(p.staffId);
    const r = prior.get(k) || { gross: 0, tds: 0, pf: 0 };
    r.gross += p.gross || 0;
    r.tds += p.statutory?.tds || 0;
    r.pf += p.statutory?.pfEmployee || 0;
    prior.set(k, r);
  }
  const existing = new Map((await Payslip.find({ rootAccountId: tenantId, runId: run._id }).lean()).map((p) => [String(p.staffId), p]));
  const skipped = [];
  for (const s of staff) {
    const structure = structures.get(String(s._id));
    if (!structure) {
      skipped.push({ staffId: String(s._id), name: name(s), reason: 'No salary set' });
      continue;
    }
    const d = days.get(String(s._id));
    // Joined or left during the month: only the days employed count.
    let working = d.workingDays;
    let paid = d.paidDays;
    if (s.joiningDate && s.joiningDate > start) paid = Math.max(0, paid - Math.round(((s.joiningDate - start) / 86400000 / end.getUTCDate()) * working));
    if (s.leavingDate && s.leavingDate < end) paid = Math.max(0, paid - Math.round(((end - s.leavingDate) / 86400000 / end.getUTCDate()) * working));
    const prev = existing.get(String(s._id));
    const pr = prior.get(String(s._id)) || { gross: 0, tds: 0, pf: 0 };
    const c = compute({ structure, days: { working, paid }, settings, month: run.month, gender: s.gender, adjustments: prev?.adjustments || [], tdsOverride: prev?.statutory?.tdsOverride ?? null, monthsLeft: monthsLeftIn(run.month), taxPaidSoFar: pr.tds, grossSoFar: pr.gross, pfSoFar: pr.pf });
    const doc = {
      rootAccountId: tenantId,
      accountId: tenantId,
      runId: run._id,
      staffId: s._id,
      month: run.month,
      staff: { employeeCode: s.employeeCode, name: name(s), designation: s.designation, department: s.department, pan: s.ids?.pan || '', uan: s.ids?.uan || '', esiNumber: s.ids?.esiNumber || '', bankAccount: s.bank?.accountNumber || '', ifsc: s.bank?.ifsc || '', bankName: s.bank?.bankName || '', accountName: s.bank?.accountName || name(s) },
      days: { working, paid, lop: working - paid, unrecordedLeave: d.unrecordedLeave },
      adjustments: prev?.adjustments || [],
      ...c,
      onHold: prev?.onHold || false,
      note: prev?.note || '',
    };
    await Payslip.findOneAndUpdate({ rootAccountId: tenantId, runId: run._id, staffId: s._id }, { $set: doc }, { upsert: true });
  }
  await refreshTotals(tenantId, run._id);
  return skipped;
}

async function refreshTotals(tenantId, runId) {
  const slips = await Payslip.find({ rootAccountId: tenantId, runId }).lean();
  const sum = (f) => slips.reduce((a, p) => a + (f(p) || 0), 0);
  const totals = {
    count: slips.length,
    gross: sum((p) => p.gross),
    deductions: sum((p) => p.totalDeductions),
    net: sum((p) => p.net),
    employerPf: sum((p) => (p.statutory?.pfEmployer || 0) + (p.statutory?.epsEmployer || 0) + (p.statutory?.edli || 0) + (p.statutory?.pfAdmin || 0)),
    employerEsi: sum((p) => p.statutory?.esiEmployer),
    tds: sum((p) => p.statutory?.tds),
    pt: sum((p) => p.statutory?.pt),
  };
  await PayrollRun.updateOne({ rootAccountId: tenantId, _id: runId }, { $set: { totals } });
  return totals;
}

// ═════════ Runs ═════════

async function listRuns(ctx) {
  const tenantId = asPayroll(ctx);
  return PayrollRun.find({ rootAccountId: tenantId }).sort({ month: -1 }).limit(36).lean();
}

async function startRun(ctx, { month } = {}) {
  const tenantId = asPayroll(ctx);
  if (monthStart(month).getTime() > Date.now() + 86400000) throw httpError(400, 'You cannot run payroll for a month that has not started');
  let run = await PayrollRun.findOne({ rootAccountId: tenantId, month }).lean();
  if (run && run.status !== 'draft') throw httpError(409, `Payroll for ${month} is already ${run.status}`, 'MONTH_LOCKED');
  if (!run) {
    try {
      run = (await PayrollRun.create({ rootAccountId: tenantId, accountId: tenantId, month, createdBy: ctx.actorId })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
      run = await PayrollRun.findOne({ rootAccountId: tenantId, month }).lean();
    }
  }
  const start = monthStart(month);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const staff = await StaffRecord.find({ rootAccountId: tenantId, $or: [{ status: 'active' }, { leavingDate: { $gte: start } }], $and: [{ $or: [{ joiningDate: null }, { joiningDate: { $lt: end } }] }] }).select('_id').lean();
  const skipped = await workOut(tenantId, run, staff.map((s) => s._id));
  return { run: await PayrollRun.findOne({ rootAccountId: tenantId, _id: run._id }).lean(), skipped };
}

async function getRun(ctx, id) {
  const tenantId = asPayroll(ctx);
  const run = await PayrollRun.findOne({ rootAccountId: tenantId, _id: oid(id, 'payroll') }).lean();
  if (!run) throw httpError(404, 'Payroll not found');
  const slips = await Payslip.find({ rootAccountId: tenantId, runId: run._id }).sort({ 'staff.name': 1 }).lean();
  return { run, payslips: slips };
}

async function adjustPayslip(ctx, id, body = {}) {
  const tenantId = asPayroll(ctx);
  const p = await Payslip.findOne({ rootAccountId: tenantId, _id: oid(id, 'payslip') }).lean();
  if (!p) throw httpError(404, 'Payslip not found');
  const run = await PayrollRun.findOne({ rootAccountId: tenantId, _id: p.runId }).lean();
  if (run.status !== 'draft') throw httpError(409, 'This month is locked', 'MONTH_LOCKED');
  const set = {};
  if (Array.isArray(body.adjustments)) set.adjustments = body.adjustments.filter((a) => a && String(a.name || '').trim()).map((a) => ({ name: String(a.name).trim().slice(0, 60), kind: a.kind === 'deduction' ? 'deduction' : 'earning', amount: paise(a.amount, 'adjustment') }));
  if (body.tdsOverride !== undefined) set['statutory.tdsOverride'] = body.tdsOverride === null || body.tdsOverride === '' ? null : paise(body.tdsOverride, 'TDS');
  if (body.onHold !== undefined) set.onHold = Boolean(body.onHold);
  if (body.note !== undefined) set.note = String(body.note).slice(0, 300);
  await Payslip.updateOne({ rootAccountId: tenantId, _id: p._id }, { $set: set });
  await workOut(tenantId, run, [p.staffId]);
  await audit(ctx, tenantId, 'payroll.payslip', p._id, 'payroll.payslip.adjusted', { fields: Object.keys(set) });
  return Payslip.findOne({ rootAccountId: tenantId, _id: p._id }).lean();
}

async function lockRun(ctx, id) {
  const tenantId = asPayroll(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can lock a month’s payroll');
  const run = await PayrollRun.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'payroll'), status: 'draft' }, { $set: { status: 'locked', lockedBy: ctx.actorId, lockedAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!run) throw httpError(409, 'This payroll is not a draft');
  await audit(ctx, tenantId, 'payroll.run', run._id, 'payroll.run.locked', run.totals, 'warning');
  await require('../accounts/posting.service').postPayroll(tenantId, run);
  return run;
}

async function markPaid(ctx, id, { paidOn, reference } = {}) {
  const tenantId = asPayroll(ctx);
  const run = await PayrollRun.findOne({ rootAccountId: tenantId, _id: oid(id, 'payroll') });
  if (!run) throw httpError(404, 'Payroll not found');
  if (run.status !== 'locked') throw httpError(409, run.status === 'paid' ? 'Already marked paid' : 'Lock the payroll first');
  run.status = 'paid';
  run.paidOn = paidOn ? new Date(`${String(paidOn).slice(0, 10)}T00:00:00.000Z`) : new Date();
  run.paymentRef = String(reference || '').slice(0, 120);
  await run.save();
  await audit(ctx, tenantId, 'payroll.run', run._id, 'payroll.run.paid', { reference: run.paymentRef }, 'warning');
  await require('../accounts/posting.service').postSalaryPayment(tenantId, run.toObject());
  return run.toObject();
}

// ═════════ Files ═════════

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const rs = (p) => (p / 100).toFixed(2);

async function lockedSlips(tenantId, id) {
  const run = await PayrollRun.findOne({ rootAccountId: tenantId, _id: oid(id, 'payroll') }).lean();
  if (!run) throw httpError(404, 'Payroll not found');
  if (run.status === 'draft') throw httpError(409, 'Lock the payroll before making files', 'NOT_LOCKED');
  return { run, slips: await Payslip.find({ rootAccountId: tenantId, runId: run._id }).sort({ 'staff.name': 1 }).lean() };
}

/** Bulk NEFT upload sheet most Indian banks accept: one row per staff member. */
async function bankFile(ctx, id) {
  const tenantId = asPayroll(ctx);
  const { run, slips } = await lockedSlips(tenantId, id);
  const settings = await settingsOf(tenantId);
  const pay = slips.filter((p) => !p.onHold && p.net > 0);
  const missing = pay.filter((p) => !p.staff.bankAccount || !p.staff.ifsc).map((p) => p.staff.name);
  const lines = ['Debit account,Beneficiary name,Beneficiary account,IFSC,Amount,Payment mode,Narration'];
  for (const p of pay.filter((x) => x.staff.bankAccount && x.staff.ifsc)) lines.push([settings.bank.debitAccount, p.staff.accountName || p.staff.name, p.staff.bankAccount, p.staff.ifsc, rs(p.net), p.net >= 200000 * 100 ? 'RTGS' : 'NEFT', `Salary ${run.month}`].map(csvCell).join(','));
  await audit(ctx, tenantId, 'payroll.run', run._id, 'payroll.bank_file', { rows: lines.length - 1, missing: missing.length }, 'warning');
  return { filename: `salary-${run.month}.csv`, text: `${lines.join('\r\n')}\r\n`, missing };
}

/** EPFO ECR text file (#~# separated, one member per line). */
async function pfFile(ctx, id) {
  const tenantId = asPayroll(ctx);
  const { run, slips } = await lockedSlips(tenantId, id);
  const rows = slips.filter((p) => p.statutory?.pfEmployee > 0);
  const missing = rows.filter((p) => !p.staff.uan).map((p) => p.staff.name);
  const r0 = (p) => String(Math.round(p / 100));
  const text = rows
    .filter((p) => p.staff.uan)
    .map((p) => [p.staff.uan, p.staff.name.toUpperCase(), r0(p.gross), r0(p.statutory.pfWages), r0(p.statutory.epsWages), r0(p.statutory.epsWages), r0(p.statutory.pfEmployee), r0(p.statutory.epsEmployer), r0(p.statutory.pfEmployer), String(Math.round(p.days?.lop || 0)), '0'].join('#~#'))
    .join('\n');
  return { filename: `ecr-${run.month}.txt`, text: text ? `${text}\n` : '', missing };
}

async function esiFile(ctx, id) {
  const tenantId = asPayroll(ctx);
  const { run, slips } = await lockedSlips(tenantId, id);
  const rows = slips.filter((p) => p.statutory?.esiWages > 0);
  const lines = ['IP Number,IP Name,No of Days for which wages paid,Total Monthly Wages,Reason Code for Zero working days,Last Working Day'];
  for (const p of rows) lines.push([p.staff.esiNumber, p.staff.name, Math.round(p.days?.paid || 0), rs(p.statutory.esiWages), '', ''].map(csvCell).join(','));
  return { filename: `esi-${run.month}.csv`, text: `${lines.join('\r\n')}\r\n`, missing: rows.filter((p) => !p.staff.esiNumber).map((p) => p.staff.name) };
}

/** Month register for the books and the auditor. */
async function registerFile(ctx, id) {
  const tenantId = asPayroll(ctx);
  const { run, slips } = await lockedSlips(tenantId, id);
  const codes = [...new Set(slips.flatMap((p) => p.earnings.map((e) => e.name)))];
  const dcodes = [...new Set(slips.flatMap((p) => p.deductions.map((e) => e.name)))];
  const lines = [['Employee code', 'Name', 'Designation', 'Paid days', 'LOP days', ...codes, 'Gross', ...dcodes, 'Total deductions', 'Net pay', 'Employer PF', 'Employer ESI'].map(csvCell).join(',')];
  for (const p of slips) {
    const e = new Map(p.earnings.map((x) => [x.name, x.amount]));
    const d = new Map(p.deductions.map((x) => [x.name, x.amount]));
    lines.push([p.staff.employeeCode, p.staff.name, p.staff.designation, p.days.paid, p.days.lop, ...codes.map((c) => rs(e.get(c) || 0)), rs(p.gross), ...dcodes.map((c) => rs(d.get(c) || 0)), rs(p.totalDeductions), rs(p.net), rs((p.statutory.pfEmployer || 0) + (p.statutory.epsEmployer || 0)), rs(p.statutory.esiEmployer || 0)].map(csvCell).join(','));
  }
  return { filename: `payroll-register-${run.month}.csv`, text: `﻿${lines.join('\r\n')}\r\n`, missing: [] };
}

// ═════════ Staff self-service ═════════

async function myPayslips(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  const tenantId = oid(ctx.tenantId, 'institution');
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).select('_id').lean();
  if (!s) return [];
  const runs = await PayrollRun.find({ rootAccountId: tenantId, status: { $ne: 'draft' } }).select('_id month').lean();
  const slips = await Payslip.find({ rootAccountId: tenantId, staffId: s._id, runId: { $in: runs.map((r) => r._id) } }).sort({ month: -1 }).limit(36).lean();
  return slips.map((p) => ({ ...p, staff: { ...p.staff, bankAccount: p.staff.bankAccount ? `••••${p.staff.bankAccount.slice(-4)}` : '' } }));
}

/** School name, address and logo for the top of a printed payslip. */
async function letterhead(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  const tenantId = oid(ctx.tenantId, 'institution');
  const profile = await SchoolProfile.findOne({ rootAccountId: tenantId }).select('name address district state pincode logo').lean();
  const account = profile?.name ? null : await Account.findById(tenantId).select('name').lean();
  return {
    name: profile?.name || account?.name || '',
    address: [profile?.address, profile?.district, profile?.state, profile?.pincode].filter(Boolean).join(', '),
    logo: profile?.logo || '',
  };
}

module.exports = { letterhead, getSettings, saveSettings, suggest, suggestFor, listStructures, saveStructure, listRuns, startRun, getRun, adjustPayslip, lockRun, markPaid, bankFile, pfFile, esiFile, registerFile, myPayslips, compute, monthsLeftIn };
