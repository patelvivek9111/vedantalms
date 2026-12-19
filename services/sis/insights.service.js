/**
 * School insights: the principal's overview dashboard and a custom student report builder.
 *
 * Who sees what:
 * - School admin: everything.
 * - Office staff: the same as the admin (students, attendance, admissions, fees,
 *   welfare counts, campus), as they already see these on their own desks.
 * - Accountant: money only (collections, dues) and the student columns needed to chase
 *   fees (name, class, guardian contact, fee columns). No attendance, welfare or health.
 * Counts never include counselling note content. Every report export is audited.
 */
const mongoose = require('mongoose');
const StudentRecord = require('../../models/sis/studentRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const FeeDemand = require('../../models/sis/feeDemand.model');
const FeePayment = require('../../models/sis/feePayment.model');
const AdmissionApplication = require('../../models/sis/admissionApplication.model');
const Incident = require('../../models/sis/incident.model');
const HealthVisit = require('../../models/sis/healthVisit.model');
const Certificate = require('../../models/sis/certificate.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const TransportRoute = require('../../models/sis/transportRoute.model');
const TransportAllocation = require('../../models/sis/transportAllocation.model');
const Hostel = require('../../models/sis/hostel.model');
const HostelAllocation = require('../../models/sis/hostelAllocation.model');
const LibraryLoan = require('../../models/sis/libraryLoan.model');
const PurchaseRequest = require('../../models/sis/purchaseRequest.model');
const SavedReport = require('../../models/sis/savedReport.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const DAY = 24 * 60 * 60 * 1000;
const PRESENT = ['present', 'late', 'half_day'];
const MAX_ROWS = 5000;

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
function access(ctx) {
  const r = role(ctx);
  if (r === 'admin' || r === 'registrar') return { money: true, school: true };
  if (r === 'accountant') return { money: true, school: false };
  throw httpError(403, 'Only the school admin, Office staff and the accountant can see school insights');
}
const name = (s) => [s?.firstName, s?.middleName, s?.lastName].filter(Boolean).join(' ');
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const dayStart = (d) => new Date(`${isoDay(d)}T00:00:00.000Z`);
/** Indian academic year starts on 1 April. */
function yearStart(at = new Date()) {
  const y = at.getUTCMonth() >= 3 ? at.getUTCFullYear() : at.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 3, 1));
}
const due = (d) => Math.max(0, (d.total || 0) - (d.paid || 0) - (d.waived || 0));

// ═════════ Overview dashboard ═════════

async function attendanceSummary(tenantId, today) {
  const from = new Date(today.getTime() - 13 * DAY);
  const sheets = await DailyAttendance.find({ rootAccountId: tenantId, period: -1, date: { $gte: from, $lte: today } }).select('date classGroupId entries.status').lean();
  const byDay = new Map();
  for (const s of sheets) {
    const k = isoDay(s.date);
    const row = byDay.get(k) || { date: k, present: 0, total: 0, classes: 0 };
    row.classes += 1;
    for (const e of s.entries || []) {
      row.total += 1;
      if (PRESENT.includes(e.status)) row.present += 1;
    }
    byDay.set(k, row);
  }
  const trend = [];
  for (let t = from.getTime(); t <= today.getTime(); t += DAY) {
    const k = isoDay(t);
    const row = byDay.get(k);
    trend.push({ date: k, percent: row && row.total ? Math.round((row.present / row.total) * 1000) / 10 : null });
  }
  const todayRow = byDay.get(isoDay(today)) || { present: 0, total: 0, classes: 0 };
  const markedIds = new Set(sheets.filter((s) => isoDay(s.date) === isoDay(today)).map((s) => String(s.classGroupId)));
  const classes = await ClassGroup.find({ rootAccountId: tenantId, active: { $ne: false } }).select('classLevel section academicYear').lean();
  const latestYear = classes.map((c) => c.academicYear).sort().pop();
  const current = classes.filter((c) => c.academicYear === latestYear);
  return {
    today: {
      percent: todayRow.total ? Math.round((todayRow.present / todayRow.total) * 1000) / 10 : null,
      present: todayRow.present,
      absent: todayRow.total - todayRow.present,
      classesMarked: markedIds.size,
      classesTotal: current.length,
      notMarked: current.filter((c) => !markedIds.has(String(c._id))).map((c) => (c.section ? `${c.classLevel}-${c.section}` : c.classLevel)).slice(0, 30),
    },
    trend,
  };
}

async function moneySummary(tenantId, today) {
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const ys = yearStart(today);
  const [pays, demands] = await Promise.all([
    FeePayment.find({ rootAccountId: tenantId, status: 'valid', paidOn: { $gte: ys } }).select('amount paidOn mode').lean(),
    FeeDemand.find({ rootAccountId: tenantId, status: { $in: ['open', 'partial'] } }).select('studentId total paid waived dueDate').lean(),
  ]);
  const sum = (list) => list.reduce((a, p) => a + (p.amount || 0), 0);
  const todays = pays.filter((p) => isoDay(p.paidOn) === isoDay(today));
  const month = pays.filter((p) => p.paidOn >= monthStart);
  const byMode = {};
  for (const p of month) byMode[p.mode] = (byMode[p.mode] || 0) + p.amount;
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const s = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    const e = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i + 1, 1));
    months.push({ month: s.toISOString().slice(0, 7), amount: sum(pays.filter((p) => p.paidOn >= s && p.paidOn < e)) });
  }
  const overdue = demands.filter((d) => d.dueDate < today && due(d) > 0);
  return {
    collectedToday: sum(todays),
    receiptsToday: todays.length,
    collectedMonth: sum(month),
    collectedYear: sum(pays),
    byMode,
    months: months.filter((m) => m.month >= ys.toISOString().slice(0, 7)),
    outstanding: demands.reduce((a, d) => a + due(d), 0),
    overdue: overdue.reduce((a, d) => a + due(d), 0),
    overdueStudents: new Set(overdue.map((d) => String(d.studentId))).size,
  };
}

async function overview(ctx, { date } = {}) {
  const tenantId = tenantOf(ctx);
  const can = access(ctx);
  const today = dayStart(date || new Date());
  const out = { asOf: isoDay(today), sections: { money: can.money, school: can.school } };
  if (can.money) out.money = await moneySummary(tenantId, today);
  if (!can.school) return out;

  const ys = yearStart(today);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const [students, attendance, apps, incidents, visitsToday, certs, routes, seats, hostels, beds, overdueBooks, pendingPRs] = await Promise.all([
    StudentRecord.find({ rootAccountId: tenantId, status: { $in: ['enrolled', 'withdrawn', 'transferred', 'alumni'] } }).select('status classLevel gender admissionDate leftDate createdAt').lean(),
    attendanceSummary(tenantId, today),
    AdmissionApplication.find({ rootAccountId: tenantId, createdAt: { $gte: new Date(today.getTime() - 365 * DAY) } }).select('stage').lean(),
    Incident.find({ rootAccountId: tenantId, $or: [{ status: 'open' }, { date: { $gte: new Date(today.getTime() - 30 * DAY) } }] }).select('kind severity status date').lean(),
    HealthVisit.countDocuments({ rootAccountId: tenantId, at: { $gte: today, $lt: new Date(today.getTime() + DAY) } }),
    Certificate.countDocuments({ rootAccountId: tenantId, status: 'issued', issuedAt: { $gte: monthStart } }),
    TransportRoute.find({ rootAccountId: tenantId, active: true }).select('vehicle.capacity').lean(),
    TransportAllocation.countDocuments({ rootAccountId: tenantId, active: true }),
    Hostel.find({ rootAccountId: tenantId, active: { $ne: false } }).select('rooms.beds').lean(),
    HostelAllocation.countDocuments({ rootAccountId: tenantId, active: true }),
    LibraryLoan.countDocuments({ rootAccountId: tenantId, returnedAt: null, dueAt: { $lt: today } }),
    PurchaseRequest.countDocuments({ rootAccountId: tenantId, status: 'pending' }),
  ]);
  const enrolled = students.filter((s) => s.status === 'enrolled');
  const byClass = {};
  const byGender = {};
  for (const s of enrolled) {
    const k = s.classLevel || 'Not set';
    byClass[k] = (byClass[k] || 0) + 1;
    byGender[s.gender || 'undisclosed'] = (byGender[s.gender || 'undisclosed'] || 0) + 1;
  }
  const stages = {};
  for (const a of apps) stages[a.stage] = (stages[a.stage] || 0) + 1;
  out.students = {
    enrolled: enrolled.length,
    joinedThisYear: enrolled.filter((s) => (s.admissionDate && s.admissionDate >= ys) || (!s.admissionDate && s.createdAt && s.createdAt >= ys)).length,
    leftThisYear: students.filter((s) => s.status !== 'enrolled' && s.leftDate && s.leftDate >= ys).length,
    byClass: Object.entries(byClass)
      .map(([classLevel, count]) => ({ classLevel, count }))
      .sort((a, b) => a.classLevel.localeCompare(b.classLevel, 'en', { numeric: true })),
    byGender,
  };
  out.attendance = attendance;
  out.admissions = { stages, total: apps.length };
  out.welfare = {
    openConcerns: incidents.filter((i) => i.kind === 'concern' && i.status === 'open').length,
    seriousOpen: incidents.filter((i) => i.kind === 'concern' && i.status === 'open' && i.severity === 'serious').length,
    meritsMonth: incidents.filter((i) => i.kind === 'merit' && i.date >= new Date(today.getTime() - 30 * DAY)).length,
    sickRoomToday: visitsToday,
  };
  const busSeats = routes.reduce((a, r) => a + (r.vehicle?.capacity || 0), 0);
  const bedTotal = hostels.reduce((a, h) => a + (h.rooms || []).reduce((b, r) => b + (r.beds || 0), 0), 0);
  out.campus = { busRoutes: routes.length, busSeats, busRiders: seats, hostelBeds: bedTotal, hostelOccupied: beds, overdueBooks, pendingPurchaseRequests: pendingPRs, certificatesMonth: certs };
  return out;
}

// ═════════ Custom report builder ═════════

/**
 * Columns a report can show. `need` names the extra data a column pulls in, so a
 * report only loads what it shows. `money` columns need fee access; `school` columns
 * need the Office or the admin.
 */
const COLUMNS = {
  admissionNumber: { label: 'Admission no.', get: (s) => s.admissionNumber },
  name: { label: 'Name', get: (s) => name(s) },
  classLevel: { label: 'Class', get: (s) => s.classLevel },
  section: { label: 'Section', get: (s) => s.section },
  rollNumber: { label: 'Roll no.', get: (s) => s.rollNumber },
  status: { label: 'Status', get: (s) => s.status },
  guardianName: { label: 'Guardian', need: 'guardian', get: (s, x) => x.guardian?.name || '' },
  guardianPhone: { label: 'Guardian phone', need: 'guardian', get: (s, x) => x.guardian?.phone || '' },
  guardianEmail: { label: 'Guardian email', need: 'guardian', get: (s, x) => x.guardian?.email || '' },
  feeDue: { label: 'Fee due (₹)', need: 'fees', money: true, get: (s, x) => (x.fees?.due || 0) / 100 },
  feeOverdue: { label: 'Fee overdue (₹)', need: 'fees', money: true, get: (s, x) => (x.fees?.overdue || 0) / 100 },
  gender: { label: 'Gender', school: true, get: (s) => s.gender },
  socialCategory: { label: 'Category', school: true, get: (s) => s.socialCategory },
  dateOfBirth: { label: 'Date of birth', school: true, get: (s) => (s.dateOfBirth ? isoDay(s.dateOfBirth) : '') },
  admissionDate: { label: 'Admitted on', school: true, get: (s) => (s.admissionDate ? isoDay(s.admissionDate) : '') },
  house: { label: 'House', school: true, get: (s) => s.house },
  bloodGroup: { label: 'Blood group', school: true, get: (s) => s.bloodGroup },
  apaarStatus: {
    label: 'APAAR status',
    school: true,
    get: (s) => {
      const stored = s.ids?.apaarStatus || '';
      if ((!stored || stored === 'not_started') && String(s.ids?.apaarId || '').replace(/\D/g, '').length === 12) return 'linked';
      return stored;
    },
  },
  attendancePercent: { label: 'Attendance %', need: 'attendance', school: true, get: (s, x) => x.attendance ?? '' },
  daysAbsent: { label: 'Days absent', need: 'attendance', school: true, get: (s, x) => x.absent ?? '' },
  busRoute: { label: 'Bus route', need: 'transport', school: true, get: (s, x) => x.bus || '' },
  hostel: { label: 'Hostel', need: 'hostel', school: true, get: (s, x) => x.hostel || '' },
  openConcerns: { label: 'Open concerns', need: 'conduct', school: true, get: (s, x) => x.concerns || 0 },
  booksOverdue: { label: 'Library books overdue', need: 'library', school: true, get: (s, x) => x.books || 0 },
};
const FILTERS = ['classLevel', 'section', 'status', 'gender', 'socialCategory', 'house', 'feeOverdueOnly', 'attendanceBelow', 'usesBus', 'inHostel'];

function allowedColumns(can) {
  return Object.entries(COLUMNS)
    .filter(([, c]) => (!c.money || can.money) && (!c.school || can.school))
    .map(([key, c]) => ({ key, label: c.label, money: Boolean(c.money) }));
}

function reportFields(ctx) {
  const can = access(ctx);
  return { columns: allowedColumns(can), filters: can.school ? FILTERS : FILTERS.filter((f) => ['classLevel', 'section', 'status', 'feeOverdueOnly'].includes(f)) };
}

function cleanSpec(can, spec = {}) {
  const allowed = new Set(allowedColumns(can).map((c) => c.key));
  const columns = (Array.isArray(spec.columns) ? spec.columns : []).map(String).filter((c, i, a) => a.indexOf(c) === i);
  const bad = columns.filter((c) => !allowed.has(c));
  if (bad.length) throw httpError(403, `You cannot use these columns: ${bad.join(', ')}`, 'COLUMN_NOT_ALLOWED');
  if (!columns.length) throw httpError(400, 'Pick at least one column');
  const f = spec.filters && typeof spec.filters === 'object' ? spec.filters : {};
  const filters = {};
  for (const k of FILTERS) if (f[k] !== undefined && f[k] !== '' && f[k] !== null && f[k] !== false) filters[k] = f[k];
  if (!can.school) for (const k of ['gender', 'socialCategory', 'house', 'attendanceBelow', 'usesBus', 'inHostel']) if (filters[k] !== undefined) throw httpError(403, 'You cannot filter on that', 'FILTER_NOT_ALLOWED');
  if (filters.feeOverdueOnly && !can.money) throw httpError(403, 'You cannot filter on fees', 'FILTER_NOT_ALLOWED');
  if (filters.attendanceBelow !== undefined) {
    const n = Number(filters.attendanceBelow);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw httpError(400, 'Attendance below must be 0 to 100');
    filters.attendanceBelow = n;
  }
  const sort = spec.sort && allowed.has(String(spec.sort).replace(/^-/, '')) ? String(spec.sort) : '';
  const days = Math.min(365, Math.max(7, Number(spec.days) || 90));
  return { columns, filters, sort, days };
}

async function loadExtras(tenantId, students, needs, days) {
  const ids = students.map((s) => s._id);
  const x = new Map(students.map((s) => [String(s._id), {}]));
  const at = (id) => x.get(String(id));
  const jobs = [];
  if (needs.has('guardian')) {
    jobs.push(
      (async () => {
        const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: ids } }).sort({ isPrimary: -1 }).lean();
        const gs = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).select('firstName lastName phone email').lean();
        const gMap = new Map(gs.map((g) => [String(g._id), g]));
        for (const l of links) {
          const row = at(l.studentId);
          if (row && !row.guardian && gMap.get(String(l.guardianId))) {
            const g = gMap.get(String(l.guardianId));
            row.guardian = { name: name(g), phone: g.phone, email: g.email };
          }
        }
      })()
    );
  }
  if (needs.has('fees')) {
    jobs.push(
      (async () => {
        const now = new Date();
        const ds = await FeeDemand.find({ rootAccountId: tenantId, studentId: { $in: ids }, status: { $in: ['open', 'partial'] } }).select('studentId total paid waived dueDate').lean();
        for (const d of ds) {
          const row = at(d.studentId);
          if (!row) continue;
          row.fees = row.fees || { due: 0, overdue: 0 };
          row.fees.due += due(d);
          if (d.dueDate < now) row.fees.overdue += due(d);
        }
      })()
    );
  }
  if (needs.has('attendance')) {
    jobs.push(
      (async () => {
        const from = new Date(Date.now() - days * DAY);
        const sheets = await DailyAttendance.find({ rootAccountId: tenantId, period: -1, date: { $gte: from }, 'entries.studentId': { $in: ids } }).select('entries').lean();
        const tally = new Map();
        for (const s of sheets)
          for (const e of s.entries || []) {
            const k = String(e.studentId);
            if (!x.has(k)) continue;
            const t = tally.get(k) || { p: 0, n: 0, a: 0 };
            t.n += 1;
            if (PRESENT.includes(e.status)) t.p += 1;
            if (e.status === 'absent') t.a += 1;
            tally.set(k, t);
          }
        for (const [k, t] of tally) {
          const row = x.get(k);
          row.attendance = t.n ? Math.round((t.p / t.n) * 1000) / 10 : null;
          row.absent = t.a;
        }
      })()
    );
  }
  if (needs.has('transport')) {
    jobs.push(
      (async () => {
        const as = await TransportAllocation.find({ rootAccountId: tenantId, studentId: { $in: ids }, active: true }).select('studentId routeId').lean();
        const rs = await TransportRoute.find({ rootAccountId: tenantId, _id: { $in: as.map((a) => a.routeId) } }).select('name').lean();
        const rMap = new Map(rs.map((r) => [String(r._id), r.name]));
        for (const a of as) if (at(a.studentId)) at(a.studentId).bus = rMap.get(String(a.routeId)) || '';
      })()
    );
  }
  if (needs.has('hostel')) {
    jobs.push(
      (async () => {
        const as = await HostelAllocation.find({ rootAccountId: tenantId, studentId: { $in: ids }, active: true }).select('studentId hostelId').lean();
        const hs = await Hostel.find({ rootAccountId: tenantId, _id: { $in: as.map((a) => a.hostelId) } }).select('name').lean();
        const hMap = new Map(hs.map((h) => [String(h._id), h.name]));
        for (const a of as) if (at(a.studentId)) at(a.studentId).hostel = hMap.get(String(a.hostelId)) || '';
      })()
    );
  }
  if (needs.has('conduct')) {
    jobs.push(
      (async () => {
        const is = await Incident.find({ rootAccountId: tenantId, studentIds: { $in: ids }, kind: 'concern', status: 'open' }).select('studentIds').lean();
        for (const i of is) for (const sid of i.studentIds || []) if (at(sid)) at(sid).concerns = (at(sid).concerns || 0) + 1;
      })()
    );
  }
  if (needs.has('library')) {
    jobs.push(
      (async () => {
        const ls = await LibraryLoan.find({ rootAccountId: tenantId, studentId: { $in: ids }, returnedAt: null, dueAt: { $lt: new Date() } }).select('studentId').lean();
        for (const l of ls) if (at(l.studentId)) at(l.studentId).books = (at(l.studentId).books || 0) + 1;
      })()
    );
  }
  await Promise.all(jobs);
  return x;
}

async function runReport(ctx, spec = {}, { audit = false } = {}) {
  const tenantId = tenantOf(ctx);
  const can = access(ctx);
  const { columns, filters, sort, days } = cleanSpec(can, spec);
  const q = { rootAccountId: tenantId, status: filters.status ? String(filters.status) : 'enrolled' };
  for (const k of ['classLevel', 'section', 'gender', 'socialCategory', 'house']) if (filters[k] !== undefined) q[k] = String(filters[k]);
  const students = await StudentRecord.find(q).sort({ classLevel: 1, section: 1, rollNumber: 1, firstName: 1 }).limit(MAX_ROWS + 1).lean();
  const truncated = students.length > MAX_ROWS;
  if (truncated) students.length = MAX_ROWS;
  const needs = new Set(columns.map((c) => COLUMNS[c].need).filter(Boolean));
  if (filters.feeOverdueOnly) needs.add('fees');
  if (filters.attendanceBelow !== undefined) needs.add('attendance');
  if (filters.usesBus !== undefined) needs.add('transport');
  if (filters.inHostel !== undefined) needs.add('hostel');
  const extras = await loadExtras(tenantId, students, needs, days);
  let list = students.filter((s) => {
    const x = extras.get(String(s._id));
    if (filters.feeOverdueOnly && !(x.fees?.overdue > 0)) return false;
    if (filters.attendanceBelow !== undefined && !(x.attendance !== null && x.attendance !== undefined && x.attendance < filters.attendanceBelow)) return false;
    if (filters.usesBus !== undefined && Boolean(x.bus) !== (filters.usesBus === true || filters.usesBus === 'yes')) return false;
    if (filters.inHostel !== undefined && Boolean(x.hostel) !== (filters.inHostel === true || filters.inHostel === 'yes')) return false;
    return true;
  });
  let rows = list.map((s) => {
    const x = extras.get(String(s._id));
    return Object.fromEntries(columns.map((c) => [c, COLUMNS[c].get(s, x)]));
  });
  if (sort) {
    const key = sort.replace(/^-/, '');
    const dir = sort.startsWith('-') ? -1 : 1;
    rows = rows.sort((a, b) => {
      const va = a[key];
      const vb = b[key];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va ?? '').localeCompare(String(vb ?? ''), 'en', { numeric: true }) * dir;
    });
  }
  list = null;
  if (audit) {
    await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis_report', entityId: tenantId, action: 'sis.report.exported', after: { columns, filters, rows: rows.length }, severity: 'info', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  }
  return { columns: columns.map((c) => ({ key: c, label: COLUMNS[c].label })), rows, count: rows.length, truncated, days };
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function reportCsv(ctx, spec) {
  const r = await runReport(ctx, spec, { audit: true });
  const lines = [r.columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of r.rows) lines.push(r.columns.map((c) => csvCell(row[c.key])).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

async function listSaved(ctx) {
  const tenantId = tenantOf(ctx);
  access(ctx);
  return SavedReport.find({ rootAccountId: tenantId, $or: [{ createdBy: ctx.actorId }, { shared: true }] }).sort({ name: 1 }).lean();
}

async function saveReport(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const can = access(ctx);
  const nm = String(body.name || '').trim();
  if (!nm) throw httpError(400, 'Give the report a name');
  const { columns, filters, sort } = cleanSpec(can, body);
  const fields = { name: nm.slice(0, 120), columns, filters, sort, shared: Boolean(body.shared) };
  if (id) {
    const r = await SavedReport.findOne({ rootAccountId: tenantId, _id: oid(id, 'report') });
    if (!r) throw httpError(404, 'Report not found');
    if (String(r.createdBy) !== String(ctx.actorId) && role(ctx) !== 'admin') throw httpError(403, 'Only the person who saved this report can change it');
    Object.assign(r, fields);
    await r.save();
    return r.toObject();
  }
  const u = ctx.user || {};
  return (await SavedReport.create({ rootAccountId: tenantId, accountId: tenantId, ...fields, createdBy: ctx.actorId, createdByName: name(u) })).toObject();
}

async function deleteReport(ctx, id) {
  const tenantId = tenantOf(ctx);
  access(ctx);
  const r = await SavedReport.findOne({ rootAccountId: tenantId, _id: oid(id, 'report') });
  if (!r) throw httpError(404, 'Report not found');
  if (String(r.createdBy) !== String(ctx.actorId) && role(ctx) !== 'admin') throw httpError(403, 'Only the person who saved this report can delete it');
  await SavedReport.deleteOne({ rootAccountId: tenantId, _id: r._id });
  return { deleted: true };
}

module.exports = { overview, reportFields, runReport, reportCsv, listSaved, saveReport, deleteReport, COLUMNS, yearStart };
