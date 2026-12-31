/**
 * Staff: records and documents, the daily staff register, leave and yearly appraisals.
 *
 * Who does what (the six roles only):
 * - School admin: everything; approves leave; reviews appraisals.
 * - Office staff: staff records (not bank or statutory ids), the staff register, and
 *   leave decisions. They never see salary or bank details.
 * - Accountant: reads staff records with bank and statutory ids (for payroll) and can
 *   edit those two parts only.
 * - Teachers (and any staff with a login): their own record (bank masked), their own
 *   attendance, leave requests and balances, and their own appraisal.
 */
const dayText = require('../../utils/dayText');
const { everyWord } = require('../../utils/wordSearch');
const mongoose = require('mongoose');
const StaffRecord = require('../../models/hr/staffRecord.model');
const StaffAttendance = require('../../models/hr/staffAttendance.model');
const StaffLeave = require('../../models/hr/staffLeave.model');
const Appraisal = require('../../models/hr/appraisal.model');
const HrSettings = require('../../models/hr/hrSettings.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const User = require('../../models/user.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const DAY = 24 * 60 * 60 * 1000;
const STAFF_ROLES = ['admin', 'registrar', 'accountant', 'teacher'];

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
const role = (ctx) => permissionRole(ctx.user);
const isAdmin = (ctx) => role(ctx) === 'admin';
const isOffice = (ctx) => ['admin', 'registrar'].includes(role(ctx));
const isMoney = (ctx) => ['admin', 'accountant'].includes(role(ctx));
const name = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
function day(value, label = 'date') {
  const d = new Date(`${String(value || '').slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw httpError(400, `Invalid ${label}`);
  return d;
}
const iso = (d) => new Date(d).toISOString().slice(0, 10);
/** Indian academic and leave year: 1 April to 31 March. */
function yearOf(d = new Date()) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`, start: new Date(Date.UTC(y, 3, 1)), end: new Date(Date.UTC(y + 1, 2, 31)) };
}
function audit(ctx, tenantId, entityType, entityId, action, after = {}, severity = 'info') {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}

async function settings(tenantId) {
  let s = await HrSettings.findOne({ rootAccountId: tenantId }).lean();
  if (!s) {
    try {
      s = (await HrSettings.create({ rootAccountId: tenantId, accountId: tenantId })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
      s = await HrSettings.findOne({ rootAccountId: tenantId }).lean();
    }
  }
  return s;
}

/** Hide what a viewer may not see. */
function view(ctx, s, { self = false } = {}) {
  const o = { ...s };
  if (!isMoney(ctx)) {
    const acc = o.bank?.accountNumber || '';
    o.bank = self ? { ...o.bank, accountNumber: acc ? `••••${acc.slice(-4)}` : '' } : undefined;
    if (!self) o.ids = undefined;
  }
  return o;
}

async function myStaff(ctx) {
  const tenantId = tenantOf(ctx);
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, userId: ctx.actorId, status: 'active' }).lean();
  if (!s) throw httpError(404, 'Your staff record is not set up yet. Ask the school office.', 'NO_STAFF_RECORD');
  return { tenantId, staff: s };
}

// ═════════ Settings ═════════

async function getSettings(ctx) {
  const tenantId = tenantOf(ctx);
  if (!STAFF_ROLES.includes(role(ctx))) throw httpError(403, 'Staff only');
  return settings(tenantId);
}

async function saveSettings(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can change staff settings');
  const s = await settings(tenantId);
  const set = {};
  if (Array.isArray(body.leaveTypes)) {
    const codes = new Set();
    set.leaveTypes = body.leaveTypes.map((t) => {
      const code = String(t.code || '').trim().toUpperCase();
      if (!/^[A-Z]{1,8}$/.test(code)) throw httpError(400, 'Leave codes are 1 to 8 letters');
      if (codes.has(code)) throw httpError(400, `Leave code ${code} is used twice`);
      codes.add(code);
      return { code, name: String(t.name || code).slice(0, 60), daysPerYear: Math.max(0, Math.min(366, Number(t.daysPerYear) || 0)), paid: t.paid !== false, active: t.active !== false };
    });
  }
  if (Array.isArray(body.weeklyOff)) set.weeklyOff = [...new Set(body.weeklyOff.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
  if (Array.isArray(body.holidays) && body.holidays.some((h) => h && h.date && !String(h.name || '').trim())) throw httpError(400, 'Give each holiday a name');
  if (Array.isArray(body.holidays)) set.holidays = body.holidays.filter((h) => h && h.date).map((h) => ({ date: day(h.date, 'holiday'), name: String(h.name || '').slice(0, 120) }));
  if (Array.isArray(body.appraisalCriteria)) {
    const list = body.appraisalCriteria.filter((c) => c && String(c.name || '').trim()).map((c) => ({ name: String(c.name).trim().slice(0, 120), weight: Number(c.weight) }));
    if (!list.length || list.some((c) => !Number.isFinite(c.weight) || c.weight < 1)) throw httpError(400, 'Each criterion needs a name and a weight of at least 1');
    if (list.reduce((a, c) => a + c.weight, 0) !== 100) throw httpError(400, 'Weights must add up to 100');
    set.appraisalCriteria = list;
  }
  if (Array.isArray(body.documentTypes)) set.documentTypes = body.documentTypes.map((t) => String(t).trim().slice(0, 60)).filter(Boolean);
  const out = await HrSettings.findOneAndUpdate({ rootAccountId: tenantId, _id: s._id }, { $set: set }, { returnDocument: 'after' }).lean();
  await audit(ctx, tenantId, 'hr.settings', s._id, 'hr.settings.updated', set);
  return out;
}

// ═════════ Staff records ═════════

const GENERAL = ['firstName', 'lastName', 'gender', 'phone', 'email', 'designation', 'department', 'staffType', 'employment', 'qualifications', 'experienceYears', 'address', 'emergencyContact'];
const DATES = ['dateOfBirth', 'joiningDate'];

function pickGeneral(body) {
  const out = {};
  for (const k of GENERAL) if (body[k] !== undefined) out[k] = body[k];
  for (const k of DATES) if (body[k] !== undefined) out[k] = body[k] ? day(body[k], k) : null;
  return out;
}
function pickMoney(body) {
  const out = {};
  if (body.ids && typeof body.ids === 'object') {
    for (const k of ['pan', 'uan', 'esiNumber']) if (body.ids[k] !== undefined) out[`ids.${k}`] = String(body.ids[k] || '').trim();
    if (body.ids.aadhaar !== undefined || body.ids.aadhaarLast4 !== undefined) {
      const d = String(body.ids.aadhaar || body.ids.aadhaarLast4 || '').replace(/\D/g, '');
      out['ids.aadhaarLast4'] = d ? d.slice(-4) : '';
    }
  }
  if (body.bank && typeof body.bank === 'object') for (const k of ['accountName', 'accountNumber', 'ifsc', 'bankName']) if (body.bank[k] !== undefined) out[`bank.${k}`] = String(body.bank[k] || '').replace(k === 'accountNumber' ? /\s/g : /^$/, '').trim();
  return out;
}

async function linkableUser(tenantId, userId) {
  if (!userId) return null;
  const u = await User.findOne({ _id: oid(userId, 'login'), rootAccountId: tenantId, role: { $in: STAFF_ROLES } }).select('_id firstName lastName email').setOptions({ skipTenantScope: true }).lean();
  if (!u) throw httpError(400, 'That login is not a staff login at this school');
  return u;
}

async function listStaff(ctx, { q, status = 'active', department, staffType } = {}) {
  const tenantId = tenantOf(ctx);
  if (!['admin', 'registrar', 'accountant'].includes(role(ctx))) throw httpError(403, 'Only the Office, the admin and the accountant see the staff list');
  const f = { rootAccountId: tenantId };
  if (status !== 'all') f.status = status === 'left' ? 'left' : 'active';
  if (department) f.department = String(department);
  if (staffType) f.staffType = String(staffType);
  if (q) {
    f.$and = everyWord(q, ['firstName', 'lastName', 'employeeCode', 'designation', 'phone']);
  }
  const rows = await StaffRecord.find(f).sort({ firstName: 1, lastName: 1 }).limit(1000).lean();
  return rows.map((r) => view(ctx, r));
}

async function getStaff(ctx, id) {
  const tenantId = tenantOf(ctx);
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(id, 'staff') }).lean();
  if (!s) throw httpError(404, 'Staff member not found');
  const self = s.userId && String(s.userId) === String(ctx.actorId);
  if (!self && !['admin', 'registrar', 'accountant'].includes(role(ctx))) throw httpError(403, 'You can only see your own record');
  if (isMoney(ctx) && !self) await audit(ctx, tenantId, 'hr.staff', s._id, 'hr.staff.bank_viewed');
  return view(ctx, s, { self });
}

function checkWorkDates({ joiningDate, leavingDate }) {
  if (joiningDate && leavingDate && new Date(leavingDate) < new Date(joiningDate)) throw httpError(400, 'The leaving date must be after the joining date');
}

async function createStaff(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin can add staff');
  const u = await linkableUser(tenantId, body.userId);
  const fields = pickGeneral(body);
  if (u) {
    fields.firstName = fields.firstName || u.firstName;
    fields.lastName = fields.lastName ?? u.lastName;
    fields.email = fields.email || u.email;
  }
  if (!String(fields.firstName || '').trim()) throw httpError(400, 'First name is required');
  checkWorkDates(fields);
  let code = String(body.employeeCode || '').trim();
  if (!code) code = `EMP${String(await SisCounter.next(tenantId, 'hr:employee')).padStart(4, '0')}`;
  const money = isAdmin(ctx) ? pickMoney(body) : {};
  try {
    const doc = await StaffRecord.create({ rootAccountId: tenantId, accountId: tenantId, ...fields, employeeCode: code, userId: u?._id || null, createdBy: ctx.actorId });
    if (Object.keys(money).length) await StaffRecord.updateOne({ rootAccountId: tenantId, _id: doc._id }, { $set: money }, { runValidators: true });
    await audit(ctx, tenantId, 'hr.staff', doc._id, 'hr.staff.created', { employeeCode: code });
    return view(ctx, (await StaffRecord.findOne({ rootAccountId: tenantId, _id: doc._id }).lean()) || doc.toObject());
  } catch (err) {
    if (err.code === 11000) throw httpError(409, 'That employee code or login already has a staff record', 'DUPLICATE');
    throw err;
  }
}

async function updateStaff(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(id, 'staff') });
  if (!s) throw httpError(404, 'Staff member not found');
  const set = {};
  if (isOffice(ctx)) {
    Object.assign(set, pickGeneral(body));
    if (body.employeeCode !== undefined) set.employeeCode = String(body.employeeCode).trim();
    if (body.userId !== undefined) set.userId = (await linkableUser(tenantId, body.userId))?._id || null;
    if (body.status === 'left') {
      set.status = 'left';
      set.leavingDate = body.leavingDate ? day(body.leavingDate) : new Date();
      set.leavingReason = String(body.leavingReason || '').slice(0, 300);
    } else if (body.status === 'active') {
      set.status = 'active';
      set.leavingDate = null;
    }
  }
  if (isMoney(ctx)) Object.assign(set, pickMoney(body));
  if (!Object.keys(set).length) throw httpError(403, 'You cannot change these details');
  checkWorkDates({ joiningDate: s.joiningDate, leavingDate: s.leavingDate, ...set });
  try {
    await StaffRecord.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: set }, { runValidators: true });
  } catch (err) {
    if (err.code === 11000) throw httpError(409, 'That employee code or login already has a staff record', 'DUPLICATE');
    throw err;
  }
  const money = Object.keys(set).some((k) => k.startsWith('bank.') || k.startsWith('ids.'));
  await audit(ctx, tenantId, 'hr.staff', s._id, money ? 'hr.staff.bank_changed' : 'hr.staff.updated', { fields: Object.keys(set) }, money ? 'warning' : 'info');
  return view(ctx, await StaffRecord.findOne({ rootAccountId: tenantId, _id: s._id }).lean());
}

async function setDocument(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin can update staff documents');
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(id, 'staff') });
  if (!s) throw httpError(404, 'Staff member not found');
  const type = String(body.type || '').trim().slice(0, 60);
  if (!type) throw httpError(400, 'Name the document');
  if (!['pending', 'received', 'verified'].includes(body.status)) throw httpError(400, 'Status is pending, received or verified');
  const existing = s.documents.find((d) => d.type.toLowerCase() === type.toLowerCase());
  if (existing) Object.assign(existing, { status: body.status, note: String(body.note || existing.note || '').slice(0, 300), updatedAt: new Date() });
  else s.documents.push({ type, status: body.status, note: String(body.note || '').slice(0, 300) });
  await s.save();
  return view(ctx, s.toObject());
}

/** Make records for staff logins that have none yet (first-time set-up). */
async function addMissingFromLogins(ctx) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin can add staff');
  const users = await User.find({ rootAccountId: tenantId, role: { $in: STAFF_ROLES } }).select('_id firstName lastName email role').setOptions({ skipTenantScope: true }).lean();
  const have = new Set((await StaffRecord.find({ rootAccountId: tenantId, userId: { $in: users.map((u) => u._id) } }).select('userId').lean()).map((s) => String(s.userId)));
  let added = 0;
  for (const u of users.filter((x) => !have.has(String(x._id)))) {
    await createStaff(ctx, { userId: u._id, staffType: u.role === 'teacher' ? 'teaching' : 'non_teaching', designation: { teacher: 'Teacher', registrar: 'Office staff', accountant: 'Accountant', admin: 'Principal' }[u.role] });
    added += 1;
  }
  return { added };
}

// ═════════ Staff register ═════════

async function register(ctx, { date } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin marks the staff register');
  const d = day(date || new Date());
  const [sheet, staff, leaves, s] = await Promise.all([
    StaffAttendance.findOne({ rootAccountId: tenantId, date: d }).lean(),
    StaffRecord.find({ rootAccountId: tenantId, status: 'active' }).select('employeeCode firstName lastName designation department').sort({ firstName: 1 }).lean(),
    StaffLeave.find({ rootAccountId: tenantId, status: 'approved', from: { $lte: d }, to: { $gte: d } }).select('staffId typeCode halfDay').lean(),
    settings(tenantId),
  ]);
  const onLeave = new Map(leaves.map((l) => [String(l.staffId), l]));
  const marked = new Map((sheet?.entries || []).map((e) => [String(e.staffId), e]));
  const holiday = s.holidays.find((h) => iso(h.date) === iso(d));
  return {
    date: iso(d),
    holiday: holiday?.name || (s.weeklyOff.includes(d.getUTCDay()) ? 'Weekly off' : ''),
    saved: Boolean(sheet),
    rows: staff.map((st) => {
      const e = marked.get(String(st._id));
      const l = onLeave.get(String(st._id));
      return { staff: st, status: e?.status || (l ? (l.halfDay ? 'half_day' : 'leave') : ''), inTime: e?.inTime || '', outTime: e?.outTime || '', note: e?.note || (l ? `On ${l.typeCode}` : ''), onLeave: Boolean(l) };
    }),
  };
}

async function saveRegister(ctx, { date, entries = [] } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin marks the staff register');
  const d = day(date || new Date());
  if (d.getTime() > Date.now() + DAY) throw httpError(400, 'You cannot mark a future day');
  const ids = await StaffRecord.find({ rootAccountId: tenantId, _id: { $in: entries.map((e) => oid(e.staffId, 'staff')) } }).select('_id').lean();
  const ok = new Set(ids.map((i) => String(i._id)));
  // An empty status means not marked. Anything else unknown is a mistake, not a blank.
  if (entries.some((e) => e.status && !StaffAttendance.STATUSES.includes(e.status))) throw httpError(400, `Status must be one of ${StaffAttendance.STATUSES.join(', ')}`);
  const clean = entries
    .filter((e) => ok.has(String(e.staffId)) && StaffAttendance.STATUSES.includes(e.status))
    .map((e) => ({ staffId: oid(e.staffId), status: e.status, inTime: String(e.inTime || ''), outTime: String(e.outTime || ''), note: String(e.note || '').slice(0, 200) }));
  const doc = await StaffAttendance.findOneAndUpdate({ rootAccountId: tenantId, date: d }, { $set: { entries: clean, markedBy: ctx.actorId }, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId, date: d } }, { upsert: true, returnDocument: 'after', runValidators: true }).lean();
  const counts = {};
  for (const e of doc.entries) counts[e.status] = (counts[e.status] || 0) + 1;
  return { saved: doc.entries.length, counts };
}

/**
 * Days for payroll in one month: working days (less weekly offs and holidays), days present,
 * paid leave, unpaid leave and absences. Unmarked working days count as present, so a
 * forgotten register never cuts pay.
 */
async function monthSummary(tenantId, staffIds, month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m) throw httpError(400, 'Month is YYYY-MM');
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const s = await settings(tenantId);
  const paidCodes = new Set(s.leaveTypes.filter((t) => t.paid).map((t) => t.code));
  const holidays = new Set(s.holidays.map((h) => iso(h.date)));
  const working = [];
  for (let t = start.getTime(); t < end.getTime(); t += DAY) {
    const d = new Date(t);
    if (!s.weeklyOff.includes(d.getUTCDay()) && !holidays.has(iso(d))) working.push(iso(d));
  }
  const sheets = await StaffAttendance.find({ rootAccountId: tenantId, date: { $gte: start, $lt: end } }).lean();
  const leaves = await StaffLeave.find({ rootAccountId: tenantId, staffId: { $in: staffIds }, status: 'approved', from: { $lt: end }, to: { $gte: start } }).lean();
  const out = new Map();
  for (const id of staffIds) out.set(String(id), { workingDays: working.length, present: 0, paidLeave: 0, unpaidLeave: 0, absent: 0, halfDays: 0, unrecordedLeave: 0 });
  const byDay = new Map(sheets.map((sh) => [iso(sh.date), new Map(sh.entries.map((e) => [String(e.staffId), e.status]))]));
  const leaveOn = (sid, dayIso) => leaves.find((l) => String(l.staffId) === sid && iso(l.from) <= dayIso && iso(l.to) >= dayIso);
  for (const [sid, r] of out) {
    for (const dIso of working) {
      const status = byDay.get(dIso)?.get(sid);
      const l = leaveOn(sid, dIso);
      if (l && (!status || status === 'leave' || status === 'half_day')) {
        const part = l.halfDay ? 0.5 : 1;
        if (paidCodes.has(l.typeCode)) r.paidLeave += part;
        else r.unpaidLeave += part;
        r.present += 1 - part;
        continue;
      }
      if (status === 'absent') r.absent += 1;
      else if (status === 'half_day') {
        r.halfDays += 1;
        r.present += 0.5;
        r.absent += 0.5;
      } else if (status === 'leave') {
        // Marked "on leave" in the register with no approved request: paid, but flagged for the accountant.
        r.paidLeave += 1;
        r.unrecordedLeave += 1;
      } else r.present += 1;
    }
    r.lopDays = r.absent + r.unpaidLeave;
    r.paidDays = r.workingDays - r.lopDays;
  }
  return out;
}

async function staffMonth(ctx, staffId, month) {
  const tenantId = tenantOf(ctx);
  const s = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(staffId, 'staff') }).lean();
  if (!s) throw httpError(404, 'Staff member not found');
  const self = s.userId && String(s.userId) === String(ctx.actorId);
  if (!self && !['admin', 'registrar', 'accountant'].includes(role(ctx))) throw httpError(403, 'You can only see your own attendance');
  return (await monthSummary(tenantId, [s._id], month)).get(String(s._id));
}

// ═════════ Leave ═════════

function countDays(from, to, s, halfDay) {
  if (halfDay) return 0.5;
  const holidays = new Set(s.holidays.map((h) => iso(h.date)));
  let n = 0;
  for (let t = from.getTime(); t <= to.getTime(); t += DAY) {
    const d = new Date(t);
    if (!s.weeklyOff.includes(d.getUTCDay()) && !holidays.has(iso(d))) n += 1;
  }
  return n;
}

async function balances(tenantId, staffId, at = new Date()) {
  const s = await settings(tenantId);
  const y = yearOf(at);
  const taken = await StaffLeave.aggregate([{ $match: { rootAccountId: tenantId, staffId, status: { $in: ['approved', 'requested'] }, from: { $gte: y.start, $lte: y.end } } }, { $group: { _id: { code: '$typeCode', status: '$status' }, days: { $sum: '$days' } } }]);
  return {
    year: y.label,
    types: s.leaveTypes
      .filter((t) => t.active)
      .map((t) => {
        const used = taken.find((x) => x._id.code === t.code && x._id.status === 'approved')?.days || 0;
        const pending = taken.find((x) => x._id.code === t.code && x._id.status === 'requested')?.days || 0;
        return { code: t.code, name: t.name, paid: t.paid, allowed: t.daysPerYear, used, pending, left: t.paid ? Math.max(0, t.daysPerYear - used - pending) : null };
      }),
  };
}

async function requestLeave(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  let staff;
  if (body.staffId && isOffice(ctx)) {
    staff = await StaffRecord.findOne({ rootAccountId: tenantId, _id: oid(body.staffId, 'staff'), status: 'active' }).lean();
    if (!staff) throw httpError(404, 'Staff member not found');
  } else staff = (await myStaff(ctx)).staff;
  const s = await settings(tenantId);
  const code = String(body.typeCode || '').toUpperCase();
  const type = s.leaveTypes.find((t) => t.code === code && t.active);
  if (!type) throw httpError(400, 'Choose a leave type');
  const from = day(body.from, 'start date');
  const to = body.to ? day(body.to, 'end date') : from;
  if (to < from) throw httpError(400, 'The end date is before the start');
  if (to.getTime() - from.getTime() > 200 * DAY) throw httpError(400, 'Ask for at most 200 days at a time');
  const halfDay = Boolean(body.halfDay) && from.getTime() === to.getTime();
  const days = countDays(from, to, s, halfDay);
  if (!days) throw httpError(400, 'Those days are all holidays or weekly offs');
  const reason = String(body.reason || '').trim();
  if (!reason) throw httpError(400, 'Give a reason');
  const clash = await StaffLeave.findOne({ rootAccountId: tenantId, staffId: staff._id, status: { $in: ['requested', 'approved'] }, from: { $lte: to }, to: { $gte: from } }).lean();
  if (clash) throw httpError(409, `You already asked for leave ${+clash.from === +clash.to ? `on ${dayText(clash.from)}` : `from ${dayText(clash.from)} to ${dayText(clash.to)}`}`, 'OVERLAP');
  if (type.paid) {
    const bal = (await balances(tenantId, staff._id, from)).types.find((t) => t.code === code);
    if (bal && days > bal.left) throw httpError(409, `Only ${bal.left} days of ${type.name} left this year`, 'NO_BALANCE');
  }
  const doc = await StaffLeave.create({ rootAccountId: tenantId, accountId: tenantId, staffId: staff._id, typeCode: code, from, to, halfDay, days, reason: reason.slice(0, 500), requestedBy: ctx.actorId });
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    const admins = await User.find({ rootAccountId: tenantId, role: 'admin' }).select('_id').setOptions({ skipTenantScope: true }).lean();
    await Promise.all(admins.filter((a) => String(a._id) !== String(ctx.actorId)).map((a) => createNotification(a._id, { type: 'system', title: 'Leave request', message: `${name(staff)} asked for ${days} day${days === 1 ? '' : 's'} of ${type.name} from ${dayText(from)}.`, link: '/registrar/staff' })));
  } catch (err) {
    console.error('Leave notice failed:', err.message);
  }
  return doc.toObject();
}

async function listLeave(ctx, { status, staffId, mine } = {}) {
  const tenantId = tenantOf(ctx);
  const f = { rootAccountId: tenantId };
  if (mine || !['admin', 'registrar', 'accountant'].includes(role(ctx))) f.staffId = (await myStaff(ctx)).staff._id;
  else if (staffId) f.staffId = oid(staffId, 'staff');
  if (status) f.status = String(status);
  const rows = await StaffLeave.find(f).sort({ from: -1 }).limit(300).lean();
  const staff = await StaffRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.staffId) } }).select('firstName lastName employeeCode designation').lean();
  const sMap = new Map(staff.map((x) => [String(x._id), x]));
  return rows.map((r) => ({ ...r, staff: sMap.get(String(r.staffId)) || null }));
}

async function decideLeave(ctx, id, { status, note } = {}) {
  const tenantId = tenantOf(ctx);
  const l = await StaffLeave.findOne({ rootAccountId: tenantId, _id: oid(id, 'leave') });
  if (!l) throw httpError(404, 'Leave request not found');
  const mine = await StaffRecord.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).select('_id').lean();
  const own = mine && String(mine._id) === String(l.staffId);
  if (status === 'cancelled') {
    if (!own && !isOffice(ctx)) throw httpError(403, 'You can only cancel your own leave');
    if (!['requested', 'approved'].includes(l.status)) throw httpError(409, `This leave is ${l.status}`);
    if (own && !isOffice(ctx) && l.status === 'approved' && l.from <= new Date()) throw httpError(409, 'Leave that has started can only be cancelled by the Office');
  } else if (['approved', 'rejected'].includes(status)) {
    if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin can decide leave');
    if (own && !isAdmin(ctx)) throw httpError(403, 'Someone else has to decide your own leave');
    if (l.status !== 'requested') throw httpError(409, `This leave is already ${l.status}`);
  } else throw httpError(400, 'Status is approved, rejected or cancelled');
  l.status = status;
  l.decidedBy = ctx.actorId;
  l.decidedAt = new Date();
  l.decisionNote = String(note || '').slice(0, 300);
  await l.save();
  await audit(ctx, tenantId, 'hr.leave', l._id, `hr.leave.${status}`, { days: l.days, typeCode: l.typeCode });
  if (!own) {
    try {
      const st = await StaffRecord.findOne({ rootAccountId: tenantId, _id: l.staffId }).select('userId').lean();
      if (st?.userId) {
        const { createNotification } = require('../notification/notificationCreate.service');
        await createNotification(st.userId, { type: 'system', title: `Leave ${status}`, message: `Your leave from ${dayText(l.from)} to ${dayText(l.to)} was ${status}.${l.decisionNote ? ` ${l.decisionNote}` : ''}`, link: '/my-staff' });
      }
    } catch (err) {
      console.error('Leave decision notice failed:', err.message);
    }
  }
  return l.toObject();
}

async function myOverview(ctx, { month } = {}) {
  const { tenantId, staff } = await myStaff(ctx);
  const m = month || new Date().toISOString().slice(0, 7);
  const [bal, att, leave, appraisal] = await Promise.all([
    balances(tenantId, staff._id),
    monthSummary(tenantId, [staff._id], m),
    StaffLeave.find({ rootAccountId: tenantId, staffId: staff._id }).sort({ from: -1 }).limit(30).lean(),
    Appraisal.findOne({ rootAccountId: tenantId, staffId: staff._id }).sort({ year: -1 }).lean(),
  ]);
  return { staff: view(ctx, staff, { self: true }), balances: bal, month: m, attendance: att.get(String(staff._id)), leave, appraisal: appraisal ? appraisalView(appraisal, { self: true }) : null };
}

// ═════════ Appraisals ═════════

function scoreOf(criteria) {
  const rated = criteria.filter((c) => c.reviewer);
  if (!rated.length) return null;
  const w = rated.reduce((a, c) => a + c.weight, 0);
  return Math.round((rated.reduce((a, c) => a + c.reviewer * c.weight, 0) / w) * 100) / 100;
}
/** Staff see the reviewer's ratings only once the review is shared. */
function appraisalView(a, { self }) {
  if (!self || a.status === 'shared') return a;
  return { ...a, criteria: a.criteria.map((c) => ({ ...c, reviewer: null, comment: '' })), reviewerNote: '', score: null };
}

async function startAppraisals(ctx, { year } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin starts appraisals');
  const y = String(year || yearOf().label);
  if (!/^\d{4}-\d{2}$/.test(y)) throw httpError(400, 'Year is like 2026-27');
  const s = await settings(tenantId);
  const staff = await StaffRecord.find({ rootAccountId: tenantId, status: 'active' }).select('_id').lean();
  const have = new Set((await Appraisal.find({ rootAccountId: tenantId, year: y }).select('staffId').lean()).map((a) => String(a.staffId)));
  const fresh = staff.filter((x) => !have.has(String(x._id))).map((x) => ({ rootAccountId: tenantId, accountId: tenantId, staffId: x._id, year: y, criteria: s.appraisalCriteria.map((c) => ({ name: c.name, weight: c.weight })) }));
  if (fresh.length) await Appraisal.insertMany(fresh, { ordered: false });
  return { year: y, started: fresh.length };
}

async function listAppraisals(ctx, { year } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin sees all appraisals');
  const rows = await Appraisal.find({ rootAccountId: tenantId, year: String(year || yearOf().label) }).lean();
  const staff = await StaffRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.staffId) } }).select('firstName lastName employeeCode designation').lean();
  const sMap = new Map(staff.map((x) => [String(x._id), x]));
  return rows.map((r) => ({ ...r, staff: sMap.get(String(r.staffId)) || null })).sort((a, b) => name(a.staff).localeCompare(name(b.staff)));
}

async function saveAppraisal(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const a = await Appraisal.findOne({ rootAccountId: tenantId, _id: oid(id, 'appraisal') });
  if (!a) throw httpError(404, 'Appraisal not found');
  const st = await StaffRecord.findOne({ rootAccountId: tenantId, _id: a.staffId }).select('userId').lean();
  const self = st?.userId && String(st.userId) === String(ctx.actorId);
  const rate = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw httpError(400, 'Ratings are 1 to 5');
    return n;
  };
  const byId = new Map((Array.isArray(body.criteria) ? body.criteria : []).map((c) => [String(c._id), c]));
  if (self && !isAdmin(ctx)) {
    if (a.status !== 'self_review') throw httpError(409, 'Your self-review is already sent');
    for (const c of a.criteria) if (byId.has(String(c._id))) c.self = rate(byId.get(String(c._id)).self);
    if (body.selfNote !== undefined) a.selfNote = String(body.selfNote).slice(0, 2000);
    if (body.submit) {
      if (a.criteria.some((c) => !c.self)) throw httpError(400, 'Rate yourself on every point first');
      a.status = 'with_reviewer';
    }
  } else if (isAdmin(ctx)) {
    if (a.status === 'shared' && !body.reopen) throw httpError(409, 'This review is already shared');
    if (body.reopen) a.status = 'with_reviewer';
    for (const c of a.criteria)
      if (byId.has(String(c._id))) {
        const x = byId.get(String(c._id));
        if (x.reviewer !== undefined) c.reviewer = rate(x.reviewer);
        if (x.comment !== undefined) c.comment = String(x.comment || '').slice(0, 500);
      }
    if (body.reviewerNote !== undefined) a.reviewerNote = String(body.reviewerNote).slice(0, 2000);
    if (body.goals !== undefined) a.goals = String(body.goals).slice(0, 2000);
    a.score = scoreOf(a.criteria);
    a.reviewedBy = ctx.actorId;
    if (body.share) {
      if (a.criteria.some((c) => !c.reviewer)) throw httpError(400, 'Rate every point before sharing');
      a.status = 'shared';
      a.sharedAt = new Date();
    }
  } else throw httpError(403, 'You can only fill in your own appraisal');
  await a.save();
  if (a.status === 'shared' && body.share) await audit(ctx, tenantId, 'hr.appraisal', a._id, 'hr.appraisal.shared', { score: a.score });
  return appraisalView(a.toObject(), { self: self && !isAdmin(ctx) });
}

module.exports = {
  getSettings,
  saveSettings,
  listStaff,
  getStaff,
  createStaff,
  updateStaff,
  setDocument,
  addMissingFromLogins,
  register,
  saveRegister,
  monthSummary,
  staffMonth,
  balances,
  requestLeave,
  listLeave,
  decideLeave,
  myOverview,
  startAppraisals,
  listAppraisals,
  saveAppraisal,
  yearOf,
};
