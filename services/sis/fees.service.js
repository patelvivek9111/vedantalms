/**
 * Fees: heads, structures with instalments, concessions, demands per student, counter receipts,
 * late fees, dues and reminders, the student ledger, the unpaid-fee hold and the Tally export.
 *
 * Every amount is in paise (whole numbers), so sums never drift.
 */
const mongoose = require('mongoose');
const FeeSettings = require('../../models/sis/feeSettings.model');
const FeeHead = require('../../models/sis/feeHead.model');
const FeeStructure = require('../../models/sis/feeStructure.model');
const FeeConcession = require('../../models/sis/feeConcession.model');
const FeeDemand = require('../../models/sis/feeDemand.model');
const FeePayment = require('../../models/sis/feePayment.model');
const FeeHold = require('../../models/sis/feeHold.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const DAY = 86400000;
const { PAYMENT_MODES } = FeePayment;
const MODE_TEXT = { cash: 'Cash', cheque: 'Cheque', dd: 'Demand draft', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', online: 'Online' };

const { withTransaction } = require('../../utils/withTransaction');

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

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}

function paise(v, label = 'amount') {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) throw httpError(400, `${label} must be a whole number of paise`);
  return n;
}

function day(value, label = 'date') {
  const d = new Date(`${String(value || '').slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw httpError(400, `Invalid ${label}`);
  return d;
}

const today = () => day(new Date().toISOString());
const role = (ctx) => permissionRole(ctx.user);
const isAdmin = (ctx) => role(ctx) === 'admin';

/** Indian financial year label for a date: 2027-28 runs 1 April 2027 to 31 March 2028. */
function financialYear(d) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

async function audit(ctx, tenantId, entityType, entityId, action, extra = {}) {
  await recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId, ...extra });
}

// ——— Settings and heads ———

async function getSettings(ctx) {
  const tenantId = tenantOf(ctx);
  const doc = await FeeSettings.findOne({ rootAccountId: tenantId }).lean();
  return doc || { ...new FeeSettings().toObject(), _id: null };
}

async function saveSettings(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const allowed = ['legalName', 'address', 'gstin', 'stateCode', 'pan', 'receiptPrefix', 'receiptFooter', 'cashLedger', 'bankLedger', 'studentLedgerPrefix', 'holdThreshold'];
  const set = {};
  for (const k of allowed) if (body[k] !== undefined) set[k] = body[k];
  if (set.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(set.gstin)) throw httpError(400, 'GSTIN should be 15 characters, starting with the 2-digit state code');
  if (set.gstin && !set.stateCode) set.stateCode = set.gstin.slice(0, 2);
  if (set.holdThreshold !== undefined) set.holdThreshold = paise(set.holdThreshold, 'Hold threshold');
  const doc = await FeeSettings.findOneAndUpdate(
    { rootAccountId: tenantId },
    { $set: { ...set, updatedBy: ctx.actorId }, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  await audit(ctx, tenantId, 'sis.fee_settings', doc._id, 'sis.fees.settings_updated', { after: set });
  return doc;
}

async function listHeads(ctx) {
  return FeeHead.find({ rootAccountId: tenantOf(ctx) }).sort({ name: 1 }).lean();
}

async function saveHead(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const data = {};
  for (const k of ['name', 'code', 'gstRate', 'hsnSac', 'refundable', 'ledgerName', 'active']) if (body[k] !== undefined) data[k] = body[k];
  if (data.gstRate !== undefined) data.gstRate = Number(data.gstRate);
  if (id) {
    const doc = await FeeHead.findOne({ rootAccountId: tenantId, _id: oid(id, 'fee head') });
    if (!doc) throw httpError(404, 'Fee head not found');
    doc.set(data);
    await doc.save();
    return doc.toObject();
  }
  return (await FeeHead.create({ ...data, rootAccountId: tenantId, accountId: tenantId })).toObject();
}

// ——— Structures ———

async function cleanInstalments(tenantId, list) {
  if (!Array.isArray(list) || !list.length) throw httpError(400, 'Add at least one instalment');
  const heads = await FeeHead.find({ rootAccountId: tenantId }).select('_id').lean();
  const headIds = new Set(heads.map((h) => String(h._id)));
  return list.map((i, n) => {
    const lines = (Array.isArray(i.lines) ? i.lines : [])
      .filter((l) => Number(l.amount) > 0)
      .map((l) => {
        if (!headIds.has(String(l.feeHeadId))) throw httpError(400, 'A fee head in the structure is not set up');
        return { feeHeadId: oid(l.feeHeadId, 'fee head'), amount: paise(l.amount) };
      });
    if (!lines.length) throw httpError(400, `Instalment ${n + 1} has no amounts`);
    return { ...(i._id && mongoose.Types.ObjectId.isValid(String(i._id)) ? { _id: oid(i._id) } : {}), label: String(i.label || `Instalment ${n + 1}`), dueDate: day(i.dueDate, 'due date'), lines };
  });
}

function structureTotal(s) {
  return s.instalments.reduce((a, i) => a + i.lines.reduce((b, l) => b + l.amount, 0), 0);
}

async function listStructures(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (academicYear) filter.academicYear = String(academicYear);
  const rows = await FeeStructure.find(filter).sort({ academicYear: -1, name: 1 }).lean();
  const counts = await FeeDemand.aggregate([
    { $match: { rootAccountId: tenantId, structureId: { $in: rows.map((r) => r._id) }, status: { $ne: 'cancelled' } } },
    { $group: { _id: '$structureId', students: { $addToSet: '$studentId' } } },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.students.length]));
  return rows.map((r) => ({ ...r, total: structureTotal(r), studentsBilled: byId.get(String(r._id)) || 0 }));
}

async function saveStructure(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const data = {};
  for (const k of ['name', 'academicYear', 'appliesTo']) if (body[k] !== undefined) data[k] = body[k];
  if (body.classLevels !== undefined) data.classLevels = [...new Set((body.classLevels || []).map((c) => String(c).trim()).filter(Boolean))];
  if (body.instalments !== undefined) data.instalments = await cleanInstalments(tenantId, body.instalments);
  if (body.lateFee !== undefined) {
    const lf = body.lateFee || {};
    data.lateFee = { mode: ['flat', 'per_day'].includes(lf.mode) ? lf.mode : 'none', amount: paise(lf.amount || 0), graceDays: Number(lf.graceDays) || 0, cap: paise(lf.cap || 0) };
  }
  let doc;
  if (id) {
    doc = await FeeStructure.findOne({ rootAccountId: tenantId, _id: oid(id, 'structure') });
    if (!doc) throw httpError(404, 'Fee structure not found');
    if (doc.status !== 'draft' && (data.instalments || data.classLevels)) {
      // Bills already sent out stay as they are; the change applies to students billed from now on.
      const billed = await FeeDemand.countDocuments({ rootAccountId: tenantId, structureId: doc._id, status: { $ne: 'cancelled' } });
      if (billed && data.instalments) {
        const keep = new Set(doc.instalments.map((i) => String(i._id)));
        const sent = await FeeDemand.distinct('instalmentId', { rootAccountId: tenantId, structureId: doc._id });
        for (const s of sent) if (keep.has(String(s)) && !data.instalments.some((i) => String(i._id || '') === String(s))) throw httpError(409, 'An instalment that has been billed cannot be removed. Cancel its bills first.');
      }
    }
    doc.set(data);
  } else {
    if (!data.instalments) throw httpError(400, 'Add at least one instalment');
    doc = new FeeStructure({ ...data, createdBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  }
  await doc.save();
  await audit(ctx, tenantId, 'sis.fee_structure', doc._id, id ? 'sis.fees.structure_updated' : 'sis.fees.structure_created', { after: { name: doc.name, total: structureTotal(doc) } });
  return { ...doc.toObject(), total: structureTotal(doc) };
}

// ——— Concessions and demand amounts ———

/** Work out each line's concession for a student's year, applying percent concessions per line and fixed ones from the earliest due date. */
function applyConcessions(demands, concessions, headsById) {
  for (const d of demands) for (const l of d.lines) l.concession = 0;
  const lines = demands.flatMap((d) => d.lines.map((l) => ({ d, l })));
  const eligible = (c, l) => !c.feeHeadIds?.length || c.feeHeadIds.some((h) => String(h) === String(l.feeHeadId));
  for (const c of concessions.filter((x) => x.mode === 'percent')) {
    for (const { l } of lines) if (eligible(c, l)) l.concession += Math.floor((l.amount * Math.min(100, c.value)) / 100);
  }
  for (const c of concessions.filter((x) => x.mode === 'amount')) {
    let left = c.value;
    for (const { l } of lines) {
      if (!left) break;
      if (!eligible(c, l)) continue;
      const take = Math.min(left, l.amount - l.concession);
      l.concession += take;
      left -= take;
    }
  }
  for (const d of demands) {
    for (const l of d.lines) {
      l.concession = Math.min(l.concession, l.amount);
      const rate = headsById.get(String(l.feeHeadId))?.gstRate ?? l.gstRate ?? 0;
      l.gstRate = rate;
      l.gst = Math.round(((l.amount - l.concession) * rate) / 100);
      l.total = l.amount - l.concession + l.gst;
    }
    d.total = d.lines.reduce((a, l) => a + l.total, 0);
  }
}

function statusOf(d) {
  if (d.status === 'cancelled') return 'cancelled';
  if (d.total > 0 && d.waived >= d.total) return 'waived';
  if (d.paid + d.waived >= d.total) return 'paid';
  if (d.paid > 0) return 'partial';
  return 'open';
}

/** Recompute concessions on a student's open bills for a year. Paid amounts never drop below what was paid. */
async function recalcStudentYear(tenantId, studentId, academicYear) {
  const demands = await FeeDemand.find({ rootAccountId: tenantId, studentId, academicYear, status: { $ne: 'cancelled' } }).sort({ dueDate: 1 });
  if (!demands.length) return 0;
  const concessions = await FeeConcession.find({ rootAccountId: tenantId, studentId, academicYear, active: true }).sort({ createdAt: 1 }).lean();
  const heads = await FeeHead.find({ rootAccountId: tenantId }).lean();
  const headsById = new Map(heads.map((h) => [String(h._id), h]));
  // Bills already fully settled keep their amounts; work on the rest.
  const open = demands.filter((d) => d.status !== 'paid' && d.status !== 'waived');
  const plain = demands.map((d) => ({ d, lines: d.lines.map((l) => ({ ...l.toObject() })), total: d.total }));
  applyConcessions(plain, concessions, headsById);
  let changed = 0;
  for (const p of plain) {
    if (!open.includes(p.d)) continue;
    if (p.total < p.d.paid + p.d.waived) continue; // would owe less than already paid: leave for a refund decision
    if (p.total === p.d.total && p.lines.every((l, i) => l.concession === p.d.lines[i].concession)) continue;
    p.d.lines = p.lines;
    p.d.total = p.total;
    p.d.status = statusOf(p.d);
    await p.d.save();
    changed += 1;
  }
  return changed;
}

async function listConcessions(ctx, { studentId, academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (studentId) filter.studentId = oid(studentId, 'student');
  if (academicYear) filter.academicYear = String(academicYear);
  const rows = await FeeConcession.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.studentId) } }).select('firstName lastName classLevel section admissionNumber').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));
  return rows.map((r) => ({ ...r, student: s.get(String(r.studentId)) || null }));
}

async function addConcession(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(body.studentId, 'student');
  if (!(await StudentRecord.exists({ rootAccountId: tenantId, _id: sid }))) throw httpError(404, 'Student not found');
  const mode = body.mode === 'amount' ? 'amount' : 'percent';
  const value = mode === 'percent' ? Number(body.value) : paise(body.value);
  if (!(value > 0) || (mode === 'percent' && value > 100)) throw httpError(400, mode === 'percent' ? 'Percent must be between 1 and 100' : 'Enter an amount');
  const doc = await FeeConcession.create({
    studentId: sid,
    academicYear: String(body.academicYear || ''),
    type: body.type,
    mode,
    value,
    feeHeadIds: (body.feeHeadIds || []).map((h) => oid(h, 'fee head')),
    reason: body.reason,
    approvedBy: ctx.actorId,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  const updatedBills = await recalcStudentYear(tenantId, sid, doc.academicYear);
  await audit(ctx, tenantId, 'sis.fee_concession', doc._id, 'sis.fees.concession_added', { after: { studentId: String(sid), type: doc.type, mode, value } });
  return { ...doc.toObject(), updatedBills };
}

async function endConcession(ctx, id) {
  const tenantId = tenantOf(ctx);
  const doc = await FeeConcession.findOne({ rootAccountId: tenantId, _id: oid(id, 'concession') });
  if (!doc) throw httpError(404, 'Concession not found');
  doc.active = false;
  await doc.save();
  const updatedBills = await recalcStudentYear(tenantId, doc.studentId, doc.academicYear);
  await audit(ctx, tenantId, 'sis.fee_concession', doc._id, 'sis.fees.concession_ended', {});
  return { ...doc.toObject(), updatedBills };
}

/** Students who share a parent or guardian, so a sibling discount can be given. Eldest class first. */
async function siblingGroups(ctx) {
  const tenantId = tenantOf(ctx);
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled' }).select('firstName lastName classLevel section admissionNumber').lean();
  const ids = new Set(students.map((s) => String(s._id)));
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: students.map((s) => s._id) } }).select('studentId guardianId').lean();
  // Union students that share any guardian.
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  for (const s of ids) parent.set(s, s);
  const byGuardian = new Map();
  for (const l of links) {
    const g = String(l.guardianId);
    const s = String(l.studentId);
    if (byGuardian.has(g)) parent.set(find(s), find(byGuardian.get(g)));
    else byGuardian.set(g, s);
  }
  const groups = new Map();
  for (const s of students) {
    const root = find(String(s._id));
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(s);
  }
  const num = (c) => (Number.isFinite(Number(c)) ? Number(c) : -1);
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => num(b.classLevel) - num(a.classLevel) || a.firstName.localeCompare(b.firstName)));
}

/** Give every younger sibling (all but the eldest in each family) a concession, unless they already have a sibling one. */
async function applySiblingDiscount(ctx, { academicYear, percent, feeHeadIds = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const p = Number(percent);
  if (!(p > 0 && p <= 100)) throw httpError(400, 'Percent must be between 1 and 100');
  if (!academicYear) throw httpError(400, 'Choose the academic year');
  const groups = await siblingGroups(ctx);
  let added = 0;
  for (const g of groups) {
    for (const s of g.slice(1)) {
      if (await FeeConcession.exists({ rootAccountId: tenantId, studentId: s._id, academicYear, type: 'sibling', active: true })) continue;
      await addConcession(ctx, { studentId: s._id, academicYear, type: 'sibling', mode: 'percent', value: p, feeHeadIds, reason: 'Sibling discount' });
      added += 1;
    }
  }
  return { families: groups.length, added };
}

// ——— Billing ———

/** The bills one student gets from a structure, one per instalment. */
function billsFor(tenantId, s, studentId, headsById) {
  return s.instalments.map((i) => ({
    studentId,
    academicYear: s.academicYear,
    structureId: s._id,
    instalmentId: i._id,
    label: `${s.name}: ${i.label}`,
    dueDate: i.dueDate,
    lines: i.lines.map((l) => {
      const h = headsById.get(String(l.feeHeadId));
      return { feeHeadId: l.feeHeadId, name: h?.name || 'Fee', amount: l.amount, concession: 0, gstRate: h?.gstRate || 0, gst: 0, total: l.amount };
    }),
    total: i.lines.reduce((a, l) => a + l.amount, 0),
    rootAccountId: tenantId,
    accountId: tenantId,
  }));
}

/** An instalment that fell due longer ago than this is left out for a new student unless the Office ticks it. */
const NEW_STUDENT_GRACE_DAYS = 60;

/** The fee plans already in use for a class, with the instalments a student joining now would usually pay. */
async function plansForNewStudent(ctx, { classLevel, academicYear, joiningOn = today() }) {
  const tenantId = tenantOf(ctx);
  const rows = await FeeStructure.find({ rootAccountId: tenantId, academicYear: String(academicYear), classLevels: String(classLevel), status: 'published' }).sort({ name: 1 }).lean();
  const heads = await FeeHead.find({ rootAccountId: tenantId }).select('gstRate').lean();
  const rate = new Map(heads.map((h) => [String(h._id), h.gstRate || 0]));
  const cutoff = new Date(joiningOn.getTime() - NEW_STUDENT_GRACE_DAYS * DAY);
  return rows.map((s) => ({
    _id: s._id,
    name: s.name,
    instalments: s.instalments.map((i) => ({
      _id: i._id,
      label: i.label,
      dueDate: i.dueDate,
      amount: i.lines.reduce((a, l) => a + l.amount + Math.round((l.amount * (rate.get(String(l.feeHeadId)) || 0)) / 100), 0),
      suggested: s.appliesTo === 'new_admissions' || i.dueDate >= cutoff,
    })),
  }));
}

/**
 * Bill one new student from the plans in use for their class, for the chosen instalments only.
 * The others are kept as cancelled bills, so applying the plan again later does not add them.
 */
async function billNewStudent(ctx, studentId, { classLevel, academicYear, instalmentIds = [] }) {
  const tenantId = tenantOf(ctx);
  const chosen = new Set(instalmentIds.map(String));
  const structures = await FeeStructure.find({ rootAccountId: tenantId, academicYear: String(academicYear), classLevels: String(classLevel), status: 'published' }).lean();
  const heads = await FeeHead.find({ rootAccountId: tenantId }).lean();
  const headsById = new Map(heads.map((h) => [String(h._id), h]));
  const docs = structures.flatMap((s) => billsFor(tenantId, s, studentId, headsById));
  if (!docs.length) return { bills: 0, total: 0 };
  await FeeDemand.insertMany(docs.map((d) => (chosen.has(String(d.instalmentId)) ? d : { ...d, status: 'cancelled', note: 'Left out when the student was admitted' })));
  await recalcStudentYear(tenantId, studentId, String(academicYear));
  const billed = await FeeDemand.find({ rootAccountId: tenantId, studentId, status: { $ne: 'cancelled' } }).select('total').lean();
  const total = billed.reduce((a, d) => a + d.total, 0);
  await audit(ctx, tenantId, 'sis.student', studentId, 'sis.fees.new_student_billed', { after: { bills: billed.length, leftOut: docs.length - billed.length, total } });
  return { bills: billed.length, total };
}

/** The students a structure bills: enrolled, in its classes, and new this year when it is only for new admissions. */
function billableFilter(tenantId, s) {
  const filter = { rootAccountId: tenantId, status: 'enrolled', classLevel: { $in: s.classLevels } };
  if (s.appliesTo === 'new_admissions') {
    const [y] = String(s.academicYear).split('-');
    filter.admissionDate = { $gte: new Date(Date.UTC(Number(y), 0, 1)) };
  }
  return filter;
}

/** Each fee plan of a year with how many students it covers and how many still have no bill from it. */
async function planProgress(ctx, academicYear) {
  const tenantId = tenantOf(ctx);
  const plans = await FeeStructure.find({ rootAccountId: tenantId, academicYear: String(academicYear), status: { $ne: 'archived' } }).sort({ name: 1 }).lean();
  return Promise.all(
    plans.map(async (s) => {
      const students = await StudentRecord.find(billableFilter(tenantId, s)).distinct('_id');
      const billed = await FeeDemand.distinct('studentId', { rootAccountId: tenantId, structureId: s._id, studentId: { $in: students } });
      return { _id: s._id, name: s.name, status: s.status, classLevels: s.classLevels, students: students.length, waiting: students.length - billed.length };
    })
  );
}

/** Create bills for every enrolled student in the structure's classes who does not have them yet. */
async function applyStructure(ctx, id) {
  const tenantId = tenantOf(ctx);
  const s = await FeeStructure.findOne({ rootAccountId: tenantId, _id: oid(id, 'structure') });
  if (!s) throw httpError(404, 'Fee structure not found');
  if (s.status === 'archived') throw httpError(409, 'This structure is archived');
  if (!s.classLevels.length) throw httpError(400, 'Choose the classes this structure is for');
  const students = await StudentRecord.find(billableFilter(tenantId, s)).select('_id').lean();
  const heads = await FeeHead.find({ rootAccountId: tenantId }).lean();
  const headsById = new Map(heads.map((h) => [String(h._id), h]));
  let created = 0;
  const touched = [];
  for (const st of students) {
    const docs = billsFor(tenantId, s, st._id, headsById);
    const existing = await FeeDemand.find({ rootAccountId: tenantId, studentId: st._id, structureId: s._id }).distinct('instalmentId');
    const have = new Set(existing.map(String));
    const fresh = docs.filter((d) => !have.has(String(d.instalmentId)));
    if (!fresh.length) continue;
    try {
      await FeeDemand.insertMany(fresh, { ordered: false });
      created += fresh.length;
    } catch (err) {
      if (err.code !== 11000 && !err.writeErrors) throw err;
      created += err.insertedDocs?.length || 0;
    }
    touched.push(st._id);
  }
  for (const sid of touched) await recalcStudentYear(tenantId, sid, s.academicYear);
  if (s.status === 'draft') {
    s.status = 'published';
    await s.save();
  }
  await audit(ctx, tenantId, 'sis.fee_structure', s._id, 'sis.fees.structure_applied', { after: { students: touched.length, bills: created } });
  return { students: touched.length, bills: created };
}

/** A one-off charge for one student (lost ID card, trip, and so on). */
async function addCharge(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(body.studentId, 'student');
  if (!(await StudentRecord.exists({ rootAccountId: tenantId, _id: sid }))) throw httpError(404, 'Student not found');
  const head = await FeeHead.findOne({ rootAccountId: tenantId, _id: oid(body.feeHeadId, 'fee head') }).lean();
  if (!head) throw httpError(404, 'Fee head not found');
  const amount = paise(body.amount);
  if (!amount) throw httpError(400, 'Enter an amount');
  const gst = Math.round((amount * (head.gstRate || 0)) / 100);
  const doc = await FeeDemand.create({
    studentId: sid,
    academicYear: String(body.academicYear || financialYear(today())),
    label: String(body.label || head.name).slice(0, 120),
    dueDate: body.dueDate ? day(body.dueDate) : today(),
    lines: [{ feeHeadId: head._id, name: head.name, amount, concession: 0, gstRate: head.gstRate || 0, gst, total: amount + gst }],
    total: amount + gst,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  await audit(ctx, tenantId, 'sis.fee_demand', doc._id, 'sis.fees.charge_added', { after: { studentId: String(sid), amount } });
  return doc.toObject();
}

async function cancelDemand(ctx, id, { reason } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can cancel a bill');
  const d = await FeeDemand.findOne({ rootAccountId: tenantId, _id: oid(id, 'bill') });
  if (!d) throw httpError(404, 'Bill not found');
  if (d.paid > 0) throw httpError(409, 'This bill has payments. Cancel the receipts first.');
  d.status = 'cancelled';
  d.note = String(reason || '').slice(0, 500);
  await d.save();
  await audit(ctx, tenantId, 'sis.fee_demand', d._id, 'sis.fees.bill_cancelled', { after: { reason: d.note }, severity: 'warning' });
  return d.toObject();
}

/** Waive what is left of a bill, or only its late fee. School admin only. */
async function waive(ctx, id, { lateFeeOnly, reason } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can waive fees');
  if (!String(reason || '').trim()) throw httpError(400, 'Give a reason');
  const d = await FeeDemand.findOne({ rootAccountId: tenantId, _id: oid(id, 'bill') });
  if (!d) throw httpError(404, 'Bill not found');
  if (lateFeeOnly) d.lateFeeWaived = true;
  else d.waived = Math.max(0, d.total - d.paid);
  d.note = String(reason).slice(0, 500);
  d.status = statusOf(d);
  await d.save();
  await audit(ctx, tenantId, 'sis.fee_demand', d._id, lateFeeOnly ? 'sis.fees.late_fee_waived' : 'sis.fees.waived', { after: { waived: d.waived, reason: d.note }, severity: 'warning' });
  return d.toObject();
}

// ——— Late fees ———

async function structuresById(tenantId, demands) {
  const ids = [...new Set(demands.map((d) => String(d.structureId || '')).filter(Boolean))];
  const rows = ids.length ? await FeeStructure.find({ rootAccountId: tenantId, _id: { $in: ids } }).select('lateFee').lean() : [];
  return new Map(rows.map((r) => [String(r._id), r]));
}

function lateFeeDue(d, structure, asOf) {
  if (d.lateFeeWaived || !structure?.lateFee || structure.lateFee.mode === 'none') return 0;
  const balance = d.total - d.paid - d.waived;
  if (balance <= 0) return 0;
  const days = Math.floor((asOf - new Date(d.dueDate)) / DAY) - (structure.lateFee.graceDays || 0);
  if (days <= 0) return 0;
  let fee = structure.lateFee.mode === 'flat' ? structure.lateFee.amount : structure.lateFee.amount * days;
  if (structure.lateFee.cap > 0) fee = Math.min(fee, structure.lateFee.cap);
  return Math.max(0, fee - (d.lateFeePaid || 0));
}

// ——— Collecting money ———

async function nextReceiptNumber(tenantId, paidOn, session = null) {
  const settings = await FeeSettings.findOne({ rootAccountId: tenantId }).select('receiptPrefix').session(session).lean();
  const fy = financialYear(paidOn);
  const seq = await SisCounter.next(tenantId, `receipt:${fy}`, { session });
  return `${settings?.receiptPrefix || 'RCPT'}/${fy.slice(2).replace('-', '')}/${String(seq).padStart(5, '0')}`;
}

function splitHeads(d, amount) {
  if (!amount || !d.total) return [];
  const out = [];
  let left = amount;
  d.lines.forEach((l, i) => {
    const share = i === d.lines.length - 1 ? left : Math.round((amount * l.total) / d.total);
    left -= share;
    const taxable = l.gstRate ? Math.round((share * 100) / (100 + l.gstRate)) : share;
    out.push({ feeHeadId: l.feeHeadId, name: l.name, taxable, gstRate: l.gstRate || 0, gst: share - taxable });
  });
  return out;
}

/**
 * Take a payment. Money goes to the chosen bills (or the oldest first), late fee before the bill itself.
 * Each bill is updated with a guard so two counters cannot over-collect; on a clash everything is put back.
 */
async function collect(ctx, body = {}, { gateway } = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(body.studentId, 'student');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('firstName lastName admissionNumber').lean();
  if (!student) throw httpError(404, 'Student not found');
  const amount = paise(body.amount);
  if (!amount) throw httpError(400, 'Enter the amount received');
  const mode = String(body.mode || '');
  if (!PAYMENT_MODES.includes(mode)) throw httpError(400, 'Choose how it was paid');
  if (['cheque', 'dd'].includes(mode) && !String(body.reference || '').trim()) throw httpError(400, 'Enter the cheque or DD number');
  const paidOn = body.paidOn ? day(body.paidOn) : today();
  if (paidOn > today()) throw httpError(400, 'The payment date cannot be in the future');
  if (paidOn.getUTCFullYear() < today().getUTCFullYear() - 10) throw httpError(400, 'Check the payment date: the year looks wrong');

  const filter = { rootAccountId: tenantId, studentId: sid, status: { $in: ['open', 'partial'] } };
  if (Array.isArray(body.demandIds) && body.demandIds.length) filter._id = { $in: body.demandIds.map((x) => oid(x, 'bill')) };
  const demands = await FeeDemand.find(filter).sort({ dueDate: 1, createdAt: 1 }).lean();
  const structures = await structuresById(tenantId, demands);
  let left = amount;
  const plan = [];
  for (const d of demands) {
    if (!left) break;
    const late = Math.min(left, lateFeeDue(d, structures.get(String(d.structureId)), paidOn));
    left -= late;
    const principal = Math.min(left, d.total - d.paid - d.waived);
    left -= principal;
    if (late || principal) plan.push({ d, late, principal });
  }
  if (left > 0) {
    throw httpError(400, `That is ₹${(left / 100).toLocaleString('en-IN')} more than what is due on the chosen bills`, 'OVERPAYMENT');
  }

  // Bills, receipt number and receipt are written together: all of them or none.
  // Without transaction support (a single local server) the undo below puts the bills back.
  const payment = await withTransaction(async (session) => {
    const done = [];
    try {
      for (const p of plan) {
        const r = await FeeDemand.updateOne(
          {
            _id: p.d._id,
            rootAccountId: tenantId,
            status: { $in: ['open', 'partial'] },
            $expr: { $lte: [{ $add: ['$paid', '$waived', p.principal] }, '$total'] },
          },
          { $inc: { paid: p.principal, lateFeePaid: p.late } },
          { session }
        );
        if (!r.modifiedCount) throw httpError(409, 'These bills changed while you were entering the payment. Please check and try again.', 'CONFLICT');
        done.push(p);
      }
      for (const p of done) {
        const fresh = await FeeDemand.findOne({ _id: p.d._id, rootAccountId: tenantId }).session(session);
        fresh.status = statusOf(fresh);
        await fresh.save({ session });
      }
      const [created] = await FeePayment.create(
        [
          {
            receiptNumber: await nextReceiptNumber(tenantId, paidOn, session),
            studentId: sid,
            paidOn,
            mode,
            reference: body.reference,
            bank: body.bank,
            payerName: body.payerName,
            amount,
            allocations: plan.map((p) => ({ demandId: p.d._id, label: p.d.label, amount: p.principal, lateFee: p.late, heads: splitHeads(p.d, p.principal) })),
            collectedBy: gateway ? null : ctx.actorId,
            gateway: gateway || {},
            rootAccountId: tenantId,
            accountId: tenantId,
          },
        ],
        { session }
      );
      return created;
    } catch (err) {
      if (!session) await reverseAllocations(tenantId, done.map((p) => ({ demandId: p.d._id, amount: p.principal, lateFee: p.late })));
      throw err;
    }
  });
  await audit(ctx, tenantId, 'sis.fee_payment', payment._id, 'sis.fees.collected', { after: { receipt: payment.receiptNumber, amount, mode, studentId: String(sid) } });
  await require('../accounts/posting.service').postFeeReceipt(tenantId, payment.toObject());
  require('./webhooks.service').emit(tenantId, 'fee.payment_received', { paymentId: String(payment._id), receiptNumber: payment.receiptNumber, studentId: String(sid), admissionNumber: student.admissionNumber, amount, mode, paidOn: payment.paidOn, online: Boolean(gateway) });
  return receipt(ctx, payment._id);
}

async function reverseAllocations(tenantId, allocations, session = null) {
  for (const a of allocations) {
    await FeeDemand.updateOne({ _id: a.demandId, rootAccountId: tenantId }, { $inc: { paid: -a.amount, lateFeePaid: -(a.lateFee || 0) } }, { session });
    const d = await FeeDemand.findOne({ _id: a.demandId, rootAccountId: tenantId }).session(session);
    if (d) {
      d.paid = Math.max(0, d.paid);
      d.lateFeePaid = Math.max(0, d.lateFeePaid);
      d.status = statusOf(d);
      await d.save({ session });
    }
  }
}

/** Cancel a receipt (a mistake) or mark a cheque bounced. Accountants may cancel today's receipts; the admin any. */
async function voidPayment(ctx, id, { status, reason } = {}) {
  const tenantId = tenantOf(ctx);
  if (!['cancelled', 'bounced'].includes(status)) throw httpError(400, 'Choose cancel or bounced');
  if (!String(reason || '').trim()) throw httpError(400, 'Give a reason');
  const p = await FeePayment.findOne({ rootAccountId: tenantId, _id: oid(id, 'receipt') });
  if (!p) throw httpError(404, 'Receipt not found');
  if (p.status !== 'valid') throw httpError(409, 'This receipt is already cancelled');
  if (status === 'bounced' && !['cheque', 'dd'].includes(p.mode)) throw httpError(400, 'Only a cheque or DD can bounce');
  const sameDay = p.createdAt && Date.now() - new Date(p.createdAt).getTime() < DAY;
  if (!isAdmin(ctx) && status === 'cancelled' && !sameDay) throw httpError(403, 'Only the school admin can cancel an older receipt');
  // Cancel the receipt and give the money back to its bills together.
  const claimed = await withTransaction(async (session) => {
    const doc = await FeePayment.findOneAndUpdate(
      { _id: p._id, rootAccountId: tenantId, status: 'valid' },
      { $set: { status, statusReason: String(reason).slice(0, 500), statusChangedBy: ctx.actorId, statusChangedAt: new Date() } },
      { returnDocument: 'after', session }
    );
    if (!doc) throw httpError(409, 'This receipt is already cancelled');
    await reverseAllocations(tenantId, p.allocations, session);
    return doc;
  });
  await audit(ctx, tenantId, 'sis.fee_payment', p._id, status === 'bounced' ? 'sis.fees.cheque_bounced' : 'sis.fees.receipt_cancelled', {
    after: { receipt: p.receiptNumber, amount: p.amount, reason },
    severity: 'warning',
  });
  await require('../accounts/posting.service').reverseFeeReceipt(tenantId, claimed.toObject());
  require('./webhooks.service').emit(tenantId, 'fee.payment_cancelled', { paymentId: String(p._id), receiptNumber: p.receiptNumber, studentId: String(p.studentId), amount: p.amount, status, reason: String(reason).slice(0, 200) });
  return claimed.toObject();
}

function gstBreakup(payment, settings) {
  const rows = new Map();
  for (const a of payment.allocations) {
    for (const h of a.heads || []) {
      const k = `${h.name}|${h.gstRate}`;
      const r = rows.get(k) || { name: h.name, gstRate: h.gstRate, taxable: 0, gst: 0 };
      r.taxable += h.taxable;
      r.gst += h.gst;
      rows.set(k, r);
    }
    if (a.lateFee) {
      const r = rows.get('Late fee|0') || { name: 'Late fee', gstRate: 0, taxable: 0, gst: 0 };
      r.taxable += a.lateFee;
      rows.set('Late fee|0', r);
    }
  }
  const lines = [...rows.values()].map((r) => ({ ...r, cgst: Math.floor(r.gst / 2), sgst: r.gst - Math.floor(r.gst / 2) }));
  return { lines, gstTotal: lines.reduce((a, l) => a + l.gst, 0), gstin: settings?.gstin || '' };
}

async function receipt(ctx, id, { forStudentIds } = {}) {
  const tenantId = tenantOf(ctx);
  const p = await FeePayment.findOne({ rootAccountId: tenantId, _id: oid(id, 'receipt') }).lean();
  if (!p) throw httpError(404, 'Receipt not found');
  if (forStudentIds && !forStudentIds.some((s) => String(s) === String(p.studentId))) throw httpError(404, 'Receipt not found');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: p.studentId }).select('firstName middleName lastName admissionNumber classLevel section rollNumber').lean();
  const settings = await FeeSettings.findOne({ rootAccountId: tenantId }).lean();
  const Account = require('../../models/account.model');
  const school = (await Account.findById(tenantId).select('name').lean())?.name || '';
  return {
    ...p,
    student,
    school: { name: settings?.legalName || school, address: settings?.address || '', gstin: settings?.gstin || '', pan: settings?.pan || '', footer: settings?.receiptFooter || '' },
    gst: gstBreakup(p, settings),
  };
}

async function listPayments(ctx, { from, to, mode, status, studentId, page = 1 } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (from || to) filter.paidOn = { ...(from ? { $gte: day(from) } : {}), ...(to ? { $lte: day(to) } : {}) };
  if (mode) filter.mode = String(mode);
  if (status) filter.status = String(status);
  if (studentId) filter.studentId = oid(studentId, 'student');
  const p = Math.max(1, Number(page) || 1);
  const [rows, count, totals] = await Promise.all([
    FeePayment.find(filter).sort({ paidOn: -1, createdAt: -1 }).skip((p - 1) * 100).limit(100).lean(),
    FeePayment.countDocuments(filter),
    FeePayment.aggregate([{ $match: { ...filter, status: 'valid' } }, { $group: { _id: '$mode', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
  ]);
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.studentId) } }).select('firstName lastName classLevel section admissionNumber').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));
  return {
    rows: rows.map((r) => ({ ...r, student: s.get(String(r.studentId)) || null })),
    page: p,
    pages: Math.max(1, Math.ceil(count / 100)),
    byMode: totals,
    total: totals.reduce((a, t) => a + t.amount, 0),
  };
}

// ——— Dues, ledger, hold ———

async function dues(ctx, { classLevel, section, asOf, includeUpcoming } = {}) {
  const tenantId = tenantOf(ctx);
  const at = asOf ? day(asOf) : today();
  const sFilter = { rootAccountId: tenantId };
  if (classLevel) sFilter.classLevel = String(classLevel);
  if (section) sFilter.section = String(section);
  const filter = { rootAccountId: tenantId, status: { $in: ['open', 'partial'] } };
  if (!includeUpcoming || includeUpcoming === 'false') filter.dueDate = { $lte: at };
  if (classLevel || section) filter.studentId = { $in: await StudentRecord.find(sFilter).distinct('_id') };
  const demands = await FeeDemand.find(filter).sort({ dueDate: 1 }).limit(20000).lean();
  const structures = await structuresById(tenantId, demands);
  const byStudent = new Map();
  for (const d of demands) {
    const k = String(d.studentId);
    const row = byStudent.get(k) || { studentId: d.studentId, balance: 0, lateFee: 0, bills: 0, oldestDue: d.dueDate, lastRemindedAt: null };
    row.balance += d.total - d.paid - d.waived;
    row.lateFee += lateFeeDue(d, structures.get(String(d.structureId)), at);
    row.bills += 1;
    if (d.remindedAt && (!row.lastRemindedAt || d.remindedAt > row.lastRemindedAt)) row.lastRemindedAt = d.remindedAt;
    byStudent.set(k, row);
  }
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: [...byStudent.keys()] } })
    .select('firstName lastName classLevel section admissionNumber rollNumber status')
    .lean();
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: students.map((s) => s._id) }, $or: [{ isFeePayer: true }, { isPrimary: true }] }).lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).select('firstName lastName phone').lean();
  const g = new Map(guardians.map((x) => [String(x._id), x]));
  const contact = new Map();
  for (const l of links.sort((a, b) => Number(b.isFeePayer) - Number(a.isFeePayer))) if (!contact.has(String(l.studentId))) contact.set(String(l.studentId), g.get(String(l.guardianId)));
  const rows = students
    .map((s) => ({ ...byStudent.get(String(s._id)), student: s, contact: contact.get(String(s._id)) || null }))
    .sort((a, b) => b.balance + b.lateFee - (a.balance + a.lateFee));
  return { asOf: at, students: rows.length, total: rows.reduce((a, r) => a + r.balance, 0), lateFees: rows.reduce((a, r) => a + r.lateFee, 0), rows };
}

async function holdStatus(tenantId, studentId) {
  const [settings, manual, overdueAgg] = await Promise.all([
    FeeSettings.findOne({ rootAccountId: tenantId }).select('holdThreshold').lean(),
    FeeHold.findOne({ rootAccountId: tenantId, studentId }).sort({ createdAt: -1 }).lean(),
    FeeDemand.aggregate([
      { $match: { rootAccountId: tenantId, studentId, status: { $in: ['open', 'partial'] }, dueDate: { $lt: today() } } },
      { $group: { _id: null, overdue: { $sum: { $subtract: ['$total', { $add: ['$paid', '$waived'] }] } } } },
    ]),
  ]);
  const overdue = overdueAgg[0]?.overdue || 0;
  const threshold = settings?.holdThreshold || 0;
  const automatic = threshold > 0 && overdue > threshold;
  let onHold = automatic;
  if (manual?.action === 'hold') onHold = true;
  if (manual?.action === 'release' && (!manual.until || new Date(manual.until) >= today())) onHold = false;
  return { onHold, overdue, threshold, automatic, override: manual ? { action: manual.action, reason: manual.reason, until: manual.until, at: manual.createdAt } : null };
}

async function setHold(ctx, studentId, { action, reason, until } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can place or release a fee hold');
  if (!['hold', 'release', 'clear'].includes(action)) throw httpError(400, 'Choose hold, release or clear');
  const sid = oid(studentId, 'student');
  if (!(await StudentRecord.exists({ rootAccountId: tenantId, _id: sid }))) throw httpError(404, 'Student not found');
  if (action === 'clear') await FeeHold.deleteMany({ rootAccountId: tenantId, studentId: sid });
  else await FeeHold.create({ studentId: sid, action, reason: String(reason || '').slice(0, 500), until: until ? day(until) : null, by: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  await audit(ctx, tenantId, 'sis.fee_hold', sid, `sis.fees.hold_${action}`, { after: { reason } });
  return holdStatus(tenantId, sid);
}

/** Everything about one student's fees: bills, receipts, concessions, running balance and hold. */
async function ledger(ctx, studentId, { forParent } = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('firstName middleName lastName admissionNumber classLevel section').lean();
  if (!student) throw httpError(404, 'Student not found');
  const [demands, payments, concessions] = await Promise.all([
    FeeDemand.find({ rootAccountId: tenantId, studentId: sid }).sort({ dueDate: 1 }).lean(),
    FeePayment.find({ rootAccountId: tenantId, studentId: sid }).sort({ paidOn: 1, createdAt: 1 }).lean(),
    forParent ? [] : FeeConcession.find({ rootAccountId: tenantId, studentId: sid }).sort({ createdAt: -1 }).lean(),
  ]);
  const structures = await structuresById(tenantId, demands);
  const at = today();
  const bills = demands.map((d) => ({
    ...d,
    balance: d.status === 'cancelled' ? 0 : Math.max(0, d.total - d.paid - d.waived),
    lateFeeDue: d.status === 'cancelled' ? 0 : lateFeeDue(d, structures.get(String(d.structureId)), at),
    overdue: d.status !== 'cancelled' && d.total - d.paid - d.waived > 0 && new Date(d.dueDate) < at,
  }));
  const entries = [];
  for (const d of bills) {
    if (d.status === 'cancelled') continue;
    const concession = d.lines.reduce((a, l) => a + (l.concession || 0), 0);
    entries.push({ date: d.dueDate, kind: 'bill', text: d.label, debit: d.total + concession, credit: 0 });
    if (concession) entries.push({ date: d.dueDate, kind: 'concession', text: `Concession on ${d.label}`, debit: 0, credit: concession });
    if (d.waived) entries.push({ date: d.updatedAt, kind: 'waiver', text: `Waived: ${d.note || d.label}`, debit: 0, credit: d.waived });
  }
  for (const p of payments) {
    if (p.status !== 'valid') continue;
    const late = p.allocations.reduce((a, x) => a + (x.lateFee || 0), 0);
    if (late) entries.push({ date: p.paidOn, kind: 'late_fee', text: `Late fee (${p.receiptNumber})`, debit: late, credit: 0 });
    entries.push({ date: p.paidOn, kind: 'payment', text: `Receipt ${p.receiptNumber} (${MODE_TEXT[p.mode] || p.mode})`, debit: 0, credit: p.amount, paymentId: p._id });
  }
  entries.sort((a, b) => new Date(a.date) - new Date(b.date) || (a.kind === 'bill' ? -1 : 1));
  let running = 0;
  for (const e of entries) {
    running += e.debit - e.credit;
    e.balance = running;
  }
  const summary = {
    billed: bills.filter((b) => b.status !== 'cancelled').reduce((a, b) => a + b.total, 0),
    paid: bills.reduce((a, b) => a + b.paid, 0),
    balance: bills.reduce((a, b) => a + b.balance, 0),
    overdue: bills.filter((b) => b.overdue).reduce((a, b) => a + b.balance, 0),
    lateFeeDue: bills.reduce((a, b) => a + b.lateFeeDue, 0),
  };
  return { student, summary, bills, payments, concessions, entries, hold: forParent ? undefined : await holdStatus(tenantId, sid) };
}

// ——— Reminders ———

async function sendReminders(ctx, { studentIds, classLevel, section } = {}) {
  const tenantId = tenantOf(ctx);
  const due = await dues(ctx, { classLevel, section });
  let rows = due.rows;
  if (Array.isArray(studentIds) && studentIds.length) {
    const want = new Set(studentIds.map(String));
    rows = rows.filter((r) => want.has(String(r.studentId)));
  }
  const cutoff = new Date(Date.now() - DAY);
  rows = rows.filter((r) => !r.lastRemindedAt || new Date(r.lastRemindedAt) < cutoff);
  const { createNotification } = require('../notification/notificationCreate.service');
  const { sendEmail } = require('../../utils/emailService');
  const Account = require('../../models/account.model');
  const school = (await Account.findById(tenantId).select('name').lean())?.name || 'School';
  let inApp = 0;
  let emails = 0;
  for (const r of rows) {
    const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: r.studentId, receivesCommunication: true }).lean();
    const payers = links.filter((l) => l.isFeePayer);
    const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: (payers.length ? payers : links).map((l) => l.guardianId) } }).lean();
    const amount = `₹${((r.balance + r.lateFee) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    const text = `${r.student.firstName}'s school fees of ${amount} are overdue. Please pay at the school office${process.env.RAZORPAY_KEY_ID ? ' or in the parent app' : ''}.`;
    for (const g of guardians) {
      if (g.userId) {
        await createNotification(g.userId, { type: 'system', title: 'Fee reminder', message: text, priority: 'high', link: '/parent', metadata: { kind: 'sis_fee_reminder', studentId: String(r.studentId) } });
        inApp += 1;
      }
      if (g.email) {
        const res = await sendEmail(g.email, `${school}: fee reminder for ${r.student.firstName}`, `<p>${text}</p>`, text, { rootAccountId: tenantId });
        if (res?.success !== false) emails += 1;
      }
    }
    await FeeDemand.updateMany({ rootAccountId: tenantId, studentId: r.studentId, status: { $in: ['open', 'partial'] }, dueDate: { $lte: due.asOf } }, { $set: { remindedAt: new Date() } });
  }
  await audit(ctx, tenantId, 'sis.fee_reminder', ctx.actorId, 'sis.fees.reminders_sent', { after: { students: rows.length, inApp, emails } });
  return { students: rows.length, inApp, emails, skippedRecentlyReminded: due.rows.length - rows.length };
}

// ——— Reports and the Tally export ———

async function summary(ctx, { from, to } = {}) {
  const tenantId = tenantOf(ctx);
  const f = from ? day(from) : new Date(today().getTime() - 29 * DAY);
  const t = to ? day(to) : today();
  const [collected, byDay, outstanding] = await Promise.all([
    FeePayment.aggregate([{ $match: { rootAccountId: tenantId, status: 'valid', paidOn: { $gte: f, $lte: t } } }, { $group: { _id: '$mode', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    FeePayment.aggregate([
      { $match: { rootAccountId: tenantId, status: 'valid', paidOn: { $gte: f, $lte: t } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidOn' } }, amount: { $sum: '$amount' } } },
      { $sort: { _id: 1 } },
    ]),
    FeeDemand.aggregate([
      { $match: { rootAccountId: tenantId, status: { $in: ['open', 'partial'] } } },
      {
        $group: {
          _id: { $cond: [{ $lt: ['$dueDate', today()] }, 'overdue', 'upcoming'] },
          amount: { $sum: { $subtract: ['$total', { $add: ['$paid', '$waived'] }] } },
          students: { $addToSet: '$studentId' },
        },
      },
    ]),
  ]);
  const o = Object.fromEntries(outstanding.map((x) => [x._id, { amount: x.amount, students: x.students.length }]));
  return {
    from: f,
    to: t,
    collected: collected.reduce((a, c) => a + c.amount, 0),
    byMode: collected,
    byDay,
    overdue: o.overdue || { amount: 0, students: 0 },
    upcoming: o.upcoming || { amount: 0, students: 0 },
  };
}

const xml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rupees = (p) => (p / 100).toFixed(2);
const tallyDate = (d) => new Date(d).toISOString().slice(0, 10).replace(/-/g, '');

/**
 * Receipts as Tally Prime receipt vouchers: cash or bank is debited, each fee head's income ledger
 * credited, with output CGST/SGST and late fees on their own ledgers.
 */
async function tallyExport(ctx, { from, to, format = 'xml' } = {}) {
  const tenantId = tenantOf(ctx);
  if (!from || !to) throw httpError(400, 'Choose the dates to export');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to))) throw httpError(400, 'Dates must look like 2027-04-01');
  const payments = await FeePayment.find({ rootAccountId: tenantId, status: 'valid', paidOn: { $gte: day(from), $lte: day(to) } }).sort({ paidOn: 1, receiptNumber: 1 }).lean();
  const settings = (await FeeSettings.findOne({ rootAccountId: tenantId }).lean()) || {};
  const heads = await FeeHead.find({ rootAccountId: tenantId }).lean();
  const ledgerOf = new Map(heads.map((h) => [String(h._id), h.ledgerName || h.name]));
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: payments.map((p) => p.studentId) } }).select('firstName lastName admissionNumber').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));

  const vouchers = payments.map((p) => {
    const st = s.get(String(p.studentId));
    const credits = new Map();
    let cgst = 0;
    let sgst = 0;
    let late = 0;
    for (const a of p.allocations) {
      late += a.lateFee || 0;
      for (const h of a.heads || []) {
        const l = ledgerOf.get(String(h.feeHeadId)) || h.name;
        credits.set(l, (credits.get(l) || 0) + h.taxable);
        cgst += Math.floor(h.gst / 2);
        sgst += h.gst - Math.floor(h.gst / 2);
      }
    }
    if (late) credits.set('Late Fee', (credits.get('Late Fee') || 0) + late);
    if (cgst) credits.set('Output CGST', cgst);
    if (sgst) credits.set('Output SGST', sgst);
    return {
      date: p.paidOn,
      number: p.receiptNumber,
      debitLedger: p.mode === 'cash' ? settings.cashLedger || 'Cash' : settings.bankLedger || 'Bank',
      amount: p.amount,
      credits: [...credits.entries()],
      narration: `${st ? `${st.firstName} ${st.lastName || ''}`.trim() : ''} (${st?.admissionNumber || ''}) ${p.mode}${p.reference ? ` ${p.reference}` : ''}`.trim(),
    };
  });

  if (format === 'csv') {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Date', 'Voucher No', 'Ledger', 'Debit', 'Credit', 'Narration'].map(q).join(',')];
    for (const v of vouchers) {
      lines.push([v.date.toISOString().slice(0, 10), v.number, v.debitLedger, rupees(v.amount), '', v.narration].map(q).join(','));
      for (const [l, amt] of v.credits) lines.push([v.date.toISOString().slice(0, 10), v.number, l, '', rupees(amt), ''].map(q).join(','));
    }
    return { filename: `fee-receipts-${from}-to-${to}.csv`, contentType: 'text/csv', body: lines.join('\r\n'), vouchers: vouchers.length };
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
 <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
 <BODY><IMPORTDATA>
  <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
  <REQUESTDATA>
${vouchers
  .map(
    (v) => `   <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <VOUCHER VCHTYPE="Receipt" ACTION="Create">
     <DATE>${tallyDate(v.date)}</DATE>
     <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
     <VOUCHERNUMBER>${xml(v.number)}</VOUCHERNUMBER>
     <NARRATION>${xml(v.narration)}</NARRATION>
     <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(v.debitLedger)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${rupees(v.amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>
${v.credits.map(([l, amt]) => `     <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(l)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${rupees(amt)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('\n')}
    </VOUCHER>
   </TALLYMESSAGE>`
  )
  .join('\n')}
  </REQUESTDATA>
 </IMPORTDATA></BODY>
</ENVELOPE>
`;
  await audit(ctx, tenantId, 'sis.fee_export', ctx.actorId, 'sis.fees.tally_exported', { after: { from, to, vouchers: vouchers.length } });
  return { filename: `fee-receipts-${from}-to-${to}.xml`, contentType: 'application/xml', body, vouchers: vouchers.length };
}

module.exports = {
  financialYear,
  getSettings,
  saveSettings,
  listHeads,
  saveHead,
  listStructures,
  saveStructure,
  listConcessions,
  addConcession,
  endConcession,
  siblingGroups,
  applySiblingDiscount,
  applyStructure,
  planProgress,
  plansForNewStudent,
  billNewStudent,
  addCharge,
  cancelDemand,
  waive,
  collect,
  voidPayment,
  receipt,
  listPayments,
  dues,
  holdStatus,
  setHold,
  ledger,
  sendReminders,
  summary,
  tallyExport,
  lateFeeDue,
  applyConcessions,
};
