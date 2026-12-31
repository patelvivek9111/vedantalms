/**
 * Campus services: hostel (rooms, beds, mess menu, out-passes), library (catalogue, copies,
 * issue and return, fines) and stores (stock items, asset register, purchase requests).
 *
 * Who runs what: the Office always; named wardens for the hostel and named librarians for the
 * library (chosen by the school admin). Any staff member can raise a purchase request; only the
 * school admin approves one. Students can search the library and see their own loans. Parents
 * see their child's bed, today's menu, out-passes and library loans, and can ask for an out-pass.
 */
const mongoose = require('mongoose');
const Hostel = require('../../models/sis/hostel.model');
const HostelAllocation = require('../../models/sis/hostelAllocation.model');
const HostelLeave = require('../../models/sis/hostelLeave.model');
const LibraryBook = require('../../models/sis/libraryBook.model');
const LibraryLoan = require('../../models/sis/libraryLoan.model');
const InventoryItem = require('../../models/sis/inventoryItem.model');
const Asset = require('../../models/sis/asset.model');
const PurchaseRequest = require('../../models/sis/purchaseRequest.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const SchoolProfile = require('../../models/sis/schoolProfile.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const User = require('../../models/user.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const dayText = require('../../utils/dayText');
const { staffSettings } = require('./welfare.service');

const DAY = 24 * 60 * 60 * 1000;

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
const isStaff = (ctx) => ['admin', 'registrar', 'teacher'].includes(role(ctx));
const name = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
const rx = (q) => new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const parseDate = (v, label) => {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw httpError(400, `Invalid ${label}`);
  return d;
};

function audit(ctx, tenantId, entityType, entityId, action, after = {}, severity = 'info') {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}

async function duty(ctx, key, label) {
  const tenantId = tenantOf(ctx);
  if (isOffice(ctx)) return tenantId;
  const s = await staffSettings(tenantId);
  if ((s[key] || []).includes(String(ctx.actorId))) return tenantId;
  throw httpError(403, `Only the Office or a ${label} can do this`, 'NO_DUTY');
}
const asWarden = (ctx) => duty(ctx, 'wardenIds', 'warden');
const asLibrarian = (ctx) => duty(ctx, 'librarianIds', 'librarian');

async function notifyParents(tenantId, studentId, payload) {
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId, receivesCommunication: { $ne: false } }).lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) }, userId: { $ne: null } }).select('userId').lean();
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    for (const g of guardians) await createNotification(g.userId, { type: 'system', link: '/parent', ...payload });
  } catch (err) {
    console.warn('Campus notification not sent:', err.message);
  }
}

async function studentsById(tenantId, list) {
  const rows = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: list } }).select('firstName lastName admissionNumber classLevel section').lean();
  return new Map(rows.map((s) => [String(s._id), s]));
}

// ═════════ Hostel ═════════

function cleanRooms(rooms) {
  if (!Array.isArray(rooms) || rooms.length > 1000) throw httpError(400, 'Invalid rooms');
  const seen = new Set();
  return rooms.map((r) => {
    const number = String(r.number || '').trim();
    if (!number) throw httpError(400, 'Every room needs a number');
    if (seen.has(number.toUpperCase())) throw httpError(400, `Room ${number} is listed twice`);
    seen.add(number.toUpperCase());
    const beds = r.beds === undefined || r.beds === '' ? 2 : Number(r.beds);
    if (!Number.isInteger(beds) || beds < 1 || beds > 40) throw httpError(400, `Room ${number} needs 1 to 40 beds`);
    return { ...(r._id && mongoose.Types.ObjectId.isValid(String(r._id)) ? { _id: new mongoose.Types.ObjectId(String(r._id)) } : {}), number, floor: r.floor || '', beds };
  });
}

async function listHostels(ctx) {
  const tenantId = await asWarden(ctx);
  const hostels = await Hostel.find({ rootAccountId: tenantId }).sort({ name: 1 }).lean();
  const counts = await HostelAllocation.aggregate([{ $match: { rootAccountId: tenantId, active: true } }, { $group: { _id: '$hostelId', n: { $sum: 1 } } }]);
  const n = new Map(counts.map((c) => [String(c._id), c.n]));
  return hostels.map((h) => ({ ...h, beds: h.rooms.reduce((a, r) => a + r.beds, 0), occupied: n.get(String(h._id)) || 0 }));
}

async function saveHostel(ctx, id, body = {}) {
  const tenantId = await asWarden(ctx);
  const set = {};
  for (const k of ['name', 'gender', 'wardenName', 'wardenPhone', 'active']) if (body[k] !== undefined) set[k] = body[k];
  for (const k of ['roomFee', 'messFee']) if (body[k] !== undefined) set[k] = Math.max(0, Math.round(Number(body[k]) || 0));
  if (body.menu !== undefined) {
    if (!Array.isArray(body.menu) || body.menu.length > 28) throw httpError(400, 'Invalid menu');
    set.menu = body.menu.filter((m) => String(m.items || '').trim());
  }
  if (body.rooms !== undefined) set.rooms = cleanRooms(body.rooms);
  let h;
  if (id) {
    h = await Hostel.findOne({ rootAccountId: tenantId, _id: oid(id, 'hostel') });
    if (!h) throw httpError(404, 'Hostel not found');
    if (set.rooms) {
      const byId = new Map(set.rooms.filter((r) => r._id).map((r) => [String(r._id), r]));
      const used = await HostelAllocation.find({ rootAccountId: tenantId, hostelId: h._id, active: true }).lean();
      for (const a of used) {
        const r = byId.get(String(a.roomId));
        if (!r) throw httpError(409, 'A room you removed still has students. Move them first.', 'ROOM_IN_USE');
        if (a.bed > r.beds) throw httpError(409, `Room ${r.number} has a student in bed ${a.bed}`, 'BED_IN_USE');
      }
    }
    h.set(set);
    await h.save();
  } else {
    h = await Hostel.create({ rootAccountId: tenantId, accountId: tenantId, ...set });
  }
  await audit(ctx, tenantId, 'sis.hostel', h._id, id ? 'sis.hostel.changed' : 'sis.hostel.created', { name: h.name, rooms: h.rooms.length });
  return h.toObject();
}

async function hostelRooms(ctx, id) {
  const tenantId = await asWarden(ctx);
  const h = await Hostel.findOne({ rootAccountId: tenantId, _id: oid(id, 'hostel') }).lean();
  if (!h) throw httpError(404, 'Hostel not found');
  const allocs = await HostelAllocation.find({ rootAccountId: tenantId, hostelId: h._id, active: true }).lean();
  const sMap = await studentsById(tenantId, allocs.map((a) => a.studentId));
  const out = await HostelLeave.find({ rootAccountId: tenantId, hostelId: h._id, status: 'out' }).select('studentId').lean();
  const away = new Set(out.map((l) => String(l.studentId)));
  return {
    hostel: h,
    rooms: h.rooms.map((r) => ({
      ...r,
      beds: Array.from({ length: r.beds }, (_, i) => {
        const a = allocs.find((x) => String(x.roomId) === String(r._id) && x.bed === i + 1);
        return { bed: i + 1, allocationId: a?._id || null, student: a ? sMap.get(String(a.studentId)) || null : null, away: a ? away.has(String(a.studentId)) : false };
      }),
    })),
  };
}

async function giveBed(ctx, body = {}) {
  const tenantId = await asWarden(ctx);
  const h = await Hostel.findOne({ rootAccountId: tenantId, _id: oid(body.hostelId, 'hostel') }).lean();
  if (!h) throw httpError(404, 'Hostel not found');
  const room = h.rooms.find((r) => String(r._id) === String(body.roomId));
  if (!room) throw httpError(400, 'Choose a room in this hostel', 'NO_ROOM');
  const bed = Number(body.bed);
  if (!Number.isInteger(bed) || bed < 1 || bed > room.beds) throw httpError(400, `Room ${room.number} has beds 1 to ${room.beds}`, 'NO_BED');
  const sid = oid(body.studentId, 'student');
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('gender firstName').lean();
  if (!s) throw httpError(404, 'Student not found');
  if ((h.gender === 'boys' && s.gender === 'female') || (h.gender === 'girls' && s.gender === 'male')) throw httpError(409, `This is a ${h.gender}’ hostel`, 'WRONG_HOSTEL');
  if (await HostelAllocation.exists({ rootAccountId: tenantId, roomId: room._id, bed, active: true, studentId: { $ne: sid } })) throw httpError(409, 'That bed is taken', 'BED_TAKEN');
  await HostelAllocation.updateMany({ rootAccountId: tenantId, studentId: sid, active: true }, { $set: { active: false, to: new Date() } });
  const a = await HostelAllocation.create({ rootAccountId: tenantId, accountId: tenantId, studentId: sid, hostelId: h._id, roomId: room._id, bed, createdBy: ctx.actorId });
  await audit(ctx, tenantId, 'sis.hostel', a._id, 'sis.hostel.bed_given', { studentId: sid, hostel: h.name, room: room.number, bed });
  return a.toObject();
}

async function freeBed(ctx, allocationId) {
  const tenantId = await asWarden(ctx);
  const a = await HostelAllocation.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(allocationId, 'bed'), active: true }, { $set: { active: false, to: new Date() } }, { returnDocument: 'after' }).lean();
  if (!a) throw httpError(404, 'Bed not found');
  await audit(ctx, tenantId, 'sis.hostel', a._id, 'sis.hostel.bed_freed', { studentId: a.studentId });
  return a;
}

async function leaveList(ctx, { status } = {}) {
  const tenantId = await asWarden(ctx);
  const filter = { rootAccountId: tenantId };
  if (status) filter.status = String(status);
  else filter.status = { $in: ['requested', 'approved', 'out'] };
  const rows = await HostelLeave.find(filter).sort({ from: 1 }).limit(300).lean();
  const sMap = await studentsById(tenantId, rows.map((r) => r.studentId));
  return rows.map((r) => ({ ...r, student: sMap.get(String(r.studentId)) || null }));
}

async function createLeave(tenantId, studentId, body, actor, byParent) {
  const a = await HostelAllocation.findOne({ rootAccountId: tenantId, studentId, active: true }).lean();
  if (!a) throw httpError(409, 'This student does not live in the hostel', 'NOT_IN_HOSTEL');
  const from = parseDate(body.from, 'leaving date');
  const to = parseDate(body.to, 'return date');
  if (!from || !to || to < from) throw httpError(400, 'Give a leaving and a return date');
  return HostelLeave.create({ rootAccountId: tenantId, accountId: tenantId, studentId, hostelId: a.hostelId, from, to, reason: body.reason, goingWith: body.goingWith, requestedBy: actor, requestedByParent: byParent });
}

async function wardenLeave(ctx, body = {}) {
  const tenantId = await asWarden(ctx);
  const sid = oid(body.studentId, 'student');
  const l = await createLeave(tenantId, sid, body, ctx.actorId, false);
  l.status = 'approved';
  l.decidedBy = ctx.actorId;
  await l.save();
  await notifyParents(tenantId, sid, { title: 'Out-pass approved', message: `Out-pass from ${dayText(l.from)} to ${dayText(l.to)}: ${l.reason}` });
  return l.toObject();
}

const LEAVE_STEPS = { approve: ['requested', 'approved'], reject: ['requested', 'rejected'], out: ['approved', 'out'], back: ['out', 'returned'] };

async function moveLeave(ctx, id, { step } = {}) {
  const tenantId = await asWarden(ctx);
  const rule = LEAVE_STEPS[step];
  if (!rule) throw httpError(400, 'Invalid step');
  const l = await HostelLeave.findOne({ rootAccountId: tenantId, _id: oid(id, 'out-pass') });
  if (!l) throw httpError(404, 'Out-pass not found');
  if (l.status !== rule[0]) throw httpError(409, `This out-pass is ${l.status}`, 'WRONG_STATUS');
  l.status = rule[1];
  if (step === 'approve' || step === 'reject') l.decidedBy = ctx.actorId;
  if (step === 'out') l.leftAt = new Date();
  if (step === 'back') l.returnedAt = new Date();
  await l.save();
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: l.studentId }).select('firstName').lean();
  const msg = {
    approve: ['Out-pass approved', `${s?.firstName}'s out-pass is approved.`],
    reject: ['Out-pass not approved', `${s?.firstName}'s out-pass was not approved. Please contact the warden.`],
    out: [`${s?.firstName} has left the hostel`, `Signed out at ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}.`],
    back: [`${s?.firstName} is back at the hostel`, `Signed in at ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}.`],
  }[step];
  await notifyParents(tenantId, l.studentId, { title: msg[0], message: msg[1] });
  await audit(ctx, tenantId, 'sis.hostel', l._id, `sis.hostel.outpass_${step}`, { studentId: l.studentId });
  return l.toObject();
}

// ═════════ Library ═════════

async function librarySettings(tenantId) {
  const p = await SchoolProfile.findOne({ rootAccountId: tenantId }).select('library').lean();
  return { loanDays: 14, maxLoans: 2, staffMaxLoans: 5, finePerDay: 100, maxRenewals: 2, ...(p?.library || {}) };
}

async function saveLibrarySettings(ctx, body = {}) {
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can change library rules', 'ADMIN_ONLY');
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ['loanDays', 'maxLoans', 'staffMaxLoans', 'finePerDay', 'maxRenewals']) if (body[k] !== undefined) set[`library.${k}`] = Number(body[k]);
  await SchoolProfile.findOneAndUpdate({ rootAccountId: tenantId }, { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } }, { upsert: true, runValidators: true });
  return librarySettings(tenantId);
}

function bookView(b, full) {
  const available = b.copies.filter((c) => c.status === 'available').length;
  return { _id: b._id, title: b.title, authors: b.authors, isbn: b.isbn, publisher: b.publisher, year: b.year, subject: b.subject, language: b.language, ...(full ? { price: b.price, copies: b.copies } : {}), total: b.copies.filter((c) => c.status !== 'withdrawn').length, available };
}

/** Catalogue search, for library staff and for students. */
async function searchBooks(ctx, { q, subject } = {}) {
  const tenantId = tenantOf(ctx);
  const staff = await asLibrarian(ctx).then(() => true).catch(() => false);
  if (!staff && role(ctx) !== 'student' && !isStaff(ctx)) throw httpError(403, 'Not allowed');
  const filter = { rootAccountId: tenantId };
  if (q && String(q).trim()) {
    const r = rx(q);
    filter.$or = [{ title: r }, { authors: r }, { isbn: r }, { 'copies.accession': String(q).trim().toUpperCase() }];
  }
  if (subject) filter.subject = rx(subject);
  const rows = await LibraryBook.find(filter).sort({ title: 1 }).limit(100).lean();
  return rows.map((b) => bookView(b, staff));
}

async function saveBook(ctx, id, body = {}) {
  const tenantId = await asLibrarian(ctx);
  const set = {};
  for (const k of ['title', 'authors', 'isbn', 'publisher', 'year', 'subject', 'language']) if (body[k] !== undefined) set[k] = body[k] === '' && k === 'year' ? null : body[k];
  if (body.price !== undefined) set.price = Math.max(0, Math.round(Number(body.price) || 0));
  let b;
  if (id) {
    b = await LibraryBook.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'book') }, { $set: set }, { returnDocument: 'after', runValidators: true }).lean();
    if (!b) throw httpError(404, 'Book not found');
  } else {
    b = (await LibraryBook.create({ rootAccountId: tenantId, accountId: tenantId, ...set })).toObject();
  }
  const copies = Math.min(Math.max(Number(body.addCopies) || 0, 0), 200);
  if (copies) b = await addCopies(ctx, b._id, { count: copies, shelf: body.shelf });
  return bookView(b, true);
}

async function addCopies(ctx, bookId, { count = 1, shelf = '' } = {}) {
  const tenantId = await asLibrarian(ctx);
  const n = Math.min(Math.max(Number(count) || 1, 1), 200);
  const book = await LibraryBook.findOne({ rootAccountId: tenantId, _id: oid(bookId, 'book') });
  if (!book) throw httpError(404, 'Book not found');
  for (let i = 0; i < n; i += 1) {
    const seq = await SisCounter.next(tenantId, 'library:accession');
    book.copies.push({ accession: `ACC${String(seq).padStart(5, '0')}`, shelf });
  }
  await book.save();
  return book.toObject();
}

async function setCopyStatus(ctx, bookId, copyId, { status } = {}) {
  const tenantId = await asLibrarian(ctx);
  if (!['available', 'withdrawn'].includes(status)) throw httpError(400, 'Invalid status');
  const book = await LibraryBook.findOne({ rootAccountId: tenantId, _id: oid(bookId, 'book') });
  const copy = book?.copies.id(oid(copyId, 'copy'));
  if (!copy) throw httpError(404, 'Copy not found');
  if (copy.status === 'issued') throw httpError(409, 'This copy is lent out. Return it first.', 'COPY_ISSUED');
  copy.status = status;
  await book.save();
  return bookView(book.toObject(), true);
}

async function borrowerFor(tenantId, body) {
  if (body.studentId || body.admissionNumber) {
    const s = await StudentRecord.findOne({ rootAccountId: tenantId, ...(body.studentId ? { _id: oid(body.studentId, 'student') } : { admissionNumber: String(body.admissionNumber).trim() }) })
      .select('firstName lastName admissionNumber classLevel section status')
      .lean();
    if (!s) throw httpError(404, 'Student not found');
    if (s.status !== 'enrolled') throw httpError(409, 'This student is not enrolled', 'NOT_ENROLLED');
    return { kind: 'student', filter: { studentId: s._id }, doc: { studentId: s._id }, label: name(s), student: s };
  }
  if (body.staffUserId) {
    const u = await User.findOne({ _id: oid(body.staffUserId, 'staff'), rootAccountId: tenantId, role: { $in: ['teacher', 'registrar', 'admin', 'accountant'] } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
    if (!u) throw httpError(404, 'Staff member not found');
    return { kind: 'staff', filter: { staffUserId: u._id }, doc: { staffUserId: u._id }, label: name(u) };
  }
  throw httpError(400, 'Choose who is borrowing');
}

async function issueBook(ctx, body = {}) {
  const tenantId = await asLibrarian(ctx);
  const rules = await librarySettings(tenantId);
  const accession = String(body.accession || '').trim().toUpperCase();
  if (!accession) throw httpError(400, 'Scan or type the accession number');
  const book = await LibraryBook.findOne({ rootAccountId: tenantId, 'copies.accession': accession });
  if (!book) throw httpError(404, `No copy ${accession}`, 'NO_COPY');
  const copy = book.copies.find((c) => c.accession === accession);
  if (copy.status !== 'available') throw httpError(409, `${accession} is ${copy.status}`, 'NOT_AVAILABLE');
  const who = await borrowerFor(tenantId, body);
  const open = await LibraryLoan.find({ rootAccountId: tenantId, ...who.filter, returnedAt: null }).lean();
  const max = who.kind === 'staff' ? rules.staffMaxLoans : rules.maxLoans;
  if (open.length >= max) throw httpError(409, `${who.label} already has ${open.length} book${open.length === 1 ? '' : 's'} (limit ${max})`, 'LOAN_LIMIT');
  if (open.some((l) => new Date(l.dueAt) < new Date())) throw httpError(409, `${who.label} has an overdue book. Return it first.`, 'HAS_OVERDUE');
  const unpaid = await LibraryLoan.exists({ rootAccountId: tenantId, ...who.filter, fine: { $gt: 0 }, finePaid: false, fineWaivedReason: '' });
  if (unpaid && !body.ignoreFine) throw httpError(409, `${who.label} has an unpaid library fine`, 'FINE_DUE');
  copy.status = 'issued';
  await book.save();
  const days = who.kind === 'staff' ? rules.loanDays * 2 : rules.loanDays;
  try {
    const loan = await LibraryLoan.create({ rootAccountId: tenantId, accountId: tenantId, bookId: book._id, copyId: copy._id, accession, ...who.doc, dueAt: new Date(Date.now() + days * DAY), issuedBy: ctx.actorId });
    return { ...loan.toObject(), title: book.title, borrower: who.label };
  } catch (err) {
    copy.status = 'available';
    await book.save();
    throw err;
  }
}

function lateFine(loan, rules, at = new Date()) {
  const late = Math.floor((at.getTime() - new Date(loan.dueAt).getTime()) / DAY);
  return late > 0 ? late * rules.finePerDay : 0;
}

async function returnBook(ctx, { accession, lost } = {}) {
  const tenantId = await asLibrarian(ctx);
  const rules = await librarySettings(tenantId);
  const acc = String(accession || '').trim().toUpperCase();
  const loan = await LibraryLoan.findOne({ rootAccountId: tenantId, accession: acc, returnedAt: null });
  if (!loan) throw httpError(404, `${acc} is not lent out`, 'NOT_ISSUED');
  const book = await LibraryBook.findOne({ rootAccountId: tenantId, _id: loan.bookId });
  loan.returnedAt = new Date();
  loan.fine = lateFine(loan, rules, loan.returnedAt) + (lost ? book?.price || 0 : 0);
  loan.lost = Boolean(lost);
  await loan.save();
  if (book) {
    const copy = book.copies.id(loan.copyId);
    if (copy) copy.status = lost ? 'lost' : 'available';
    await book.save();
  }
  await audit(ctx, tenantId, 'sis.library', loan._id, lost ? 'sis.library.lost' : 'sis.library.returned', { accession: acc, fine: loan.fine });
  return { ...loan.toObject(), title: book?.title || '' };
}

async function renewBook(ctx, loanId) {
  const tenantId = tenantOf(ctx);
  const rules = await librarySettings(tenantId);
  const loan = await LibraryLoan.findOne({ rootAccountId: tenantId, _id: oid(loanId, 'loan'), returnedAt: null });
  if (!loan) throw httpError(404, 'Loan not found');
  const staff = await asLibrarian(ctx).then(() => true).catch(() => false);
  if (!staff) {
    const mine = role(ctx) === 'student' && (await StudentRecord.exists({ rootAccountId: tenantId, _id: loan.studentId, userId: ctx.actorId }));
    if (!mine) throw httpError(404, 'Loan not found');
  }
  if (loan.renewals >= rules.maxRenewals) throw httpError(409, 'No more renewals for this book', 'RENEW_LIMIT');
  if (new Date(loan.dueAt) < new Date()) throw httpError(409, 'This book is overdue. Please bring it to the library.', 'OVERDUE');
  loan.renewals += 1;
  loan.dueAt = new Date(Math.max(Date.now(), new Date(loan.dueAt).getTime()) + rules.loanDays * DAY);
  await loan.save();
  return loan.toObject();
}

async function settleFine(ctx, loanId, { paid, waiveReason } = {}) {
  const tenantId = await asLibrarian(ctx);
  const loan = await LibraryLoan.findOne({ rootAccountId: tenantId, _id: oid(loanId, 'loan') });
  if (!loan || !loan.fine) throw httpError(404, 'No fine on this loan');
  if (waiveReason) {
    if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can waive a fine', 'ADMIN_ONLY');
    loan.fineWaivedReason = String(waiveReason).slice(0, 300);
  } else if (paid) loan.finePaid = true;
  await loan.save();
  await audit(ctx, tenantId, 'sis.library', loan._id, waiveReason ? 'sis.library.fine_waived' : 'sis.library.fine_paid', { fine: loan.fine, reason: waiveReason || '' }, waiveReason ? 'warning' : 'info');
  return loan.toObject();
}

async function withBorrowers(tenantId, loans) {
  const sMap = await studentsById(tenantId, loans.map((l) => l.studentId).filter(Boolean));
  const users = await User.find({ _id: { $in: loans.map((l) => l.staffUserId).filter(Boolean) } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const uMap = new Map(users.map((u) => [String(u._id), name(u)]));
  const books = await LibraryBook.find({ rootAccountId: tenantId, _id: { $in: loans.map((l) => l.bookId) } }).select('title').lean();
  const bMap = new Map(books.map((b) => [String(b._id), b.title]));
  return loans.map((l) => ({ ...l, title: bMap.get(String(l.bookId)) || '', student: l.studentId ? sMap.get(String(l.studentId)) || null : null, staffName: l.staffUserId ? uMap.get(String(l.staffUserId)) || '' : '' }));
}

async function loans(ctx, { view = 'out', studentId } = {}) {
  const tenantId = await asLibrarian(ctx);
  const rules = await librarySettings(tenantId);
  const filter = { rootAccountId: tenantId };
  if (studentId) filter.studentId = oid(studentId, 'student');
  if (view === 'overdue') Object.assign(filter, { returnedAt: null, dueAt: { $lt: new Date() } });
  else if (view === 'fines') Object.assign(filter, { fine: { $gt: 0 }, finePaid: false, fineWaivedReason: '' });
  else if (!studentId) filter.returnedAt = null;
  const rows = await LibraryLoan.find(filter).sort({ dueAt: 1 }).limit(500).lean();
  const out = await withBorrowers(tenantId, rows);
  return out.map((l) => ({ ...l, fineSoFar: l.returnedAt ? l.fine : lateFine(l, rules) }));
}

async function myLibrary(ctx) {
  if (role(ctx) !== 'student') throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).select('_id').lean();
  if (!s) return { loans: [], rules: await librarySettings(tenantId) };
  const rules = await librarySettings(tenantId);
  const rows = await LibraryLoan.find({ rootAccountId: tenantId, studentId: s._id }).sort({ issuedAt: -1 }).limit(50).lean();
  return { loans: (await withBorrowers(tenantId, rows)).map((l) => ({ ...l, fineSoFar: l.returnedAt ? l.fine : lateFine(l, rules) })), rules };
}

// ═════════ Stores: stock, assets, purchase requests ═════════

async function listItems(ctx, { q, low } = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (q) filter.name = rx(q);
  const rows = await InventoryItem.find(filter).select('-moves').sort({ name: 1 }).limit(1000).lean();
  return low ? rows.filter((r) => r.stock <= r.reorderLevel) : rows;
}

async function saveItem(ctx, id, body = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ['name', 'category', 'unit', 'location', 'reorderLevel']) if (body[k] !== undefined) set[k] = body[k];
  if (id) {
    const it = await InventoryItem.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'item') }, { $set: set }, { returnDocument: 'after', runValidators: true }).select('-moves').lean();
    if (!it) throw httpError(404, 'Item not found');
    return it;
  }
  const it = await InventoryItem.create({ rootAccountId: tenantId, accountId: tenantId, ...set });
  if (Number(body.openingStock)) return moveStock(ctx, it._id, { qty: Number(body.openingStock), kind: 'adjusted', note: 'Opening stock' });
  return it.toObject();
}

async function moveStock(ctx, id, { qty, kind, note } = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const n = Number(qty);
  if (!Number.isFinite(n) || n === 0) throw httpError(400, 'Give a quantity');
  if (!['received', 'issued', 'adjusted'].includes(kind)) throw httpError(400, 'Invalid move');
  const signed = kind === 'issued' ? -Math.abs(n) : kind === 'received' ? Math.abs(n) : n;
  const filter = { rootAccountId: tenantId, _id: oid(id, 'item') };
  if (signed < 0) filter.stock = { $gte: -signed };
  const it = await InventoryItem.findOneAndUpdate(filter, { $inc: { stock: signed }, $push: { moves: { $each: [{ qty: signed, kind, note: note || '', by: ctx.actorId, at: new Date() }], $slice: -500 } } }, { returnDocument: 'after' }).lean();
  if (!it) {
    if (await InventoryItem.exists({ rootAccountId: tenantId, _id: filter._id })) throw httpError(409, 'Not enough in stock', 'NOT_ENOUGH');
    throw httpError(404, 'Item not found');
  }
  return it;
}

async function itemHistory(ctx, id) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const it = await InventoryItem.findOne({ rootAccountId: tenantId, _id: oid(id, 'item') }).lean();
  if (!it) throw httpError(404, 'Item not found');
  const users = await User.find({ _id: { $in: it.moves.map((m) => m.by).filter(Boolean) } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const uMap = new Map(users.map((u) => [String(u._id), name(u)]));
  return { ...it, moves: it.moves.slice().reverse().map((m) => ({ ...m, byName: uMap.get(String(m.by)) || '' })) };
}

const ASSET_FIELDS = ['name', 'category', 'location', 'assignedTo', 'serialNumber', 'vendor', 'status', 'notes'];

async function listAssets(ctx, { q, status, category } = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (status) filter.status = String(status);
  if (category) filter.category = String(category);
  if (q) filter.$or = [{ name: rx(q) }, { tag: rx(q) }, { serialNumber: rx(q) }, { location: rx(q) }, { assignedTo: rx(q) }];
  const rows = await Asset.find(filter).sort({ tag: 1 }).limit(2000).lean();
  const live = rows.filter((a) => a.status !== 'disposed');
  return { rows, totalCost: live.reduce((s, a) => s + (a.cost || 0), 0), count: live.length };
}

async function saveAsset(ctx, id, body = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ASSET_FIELDS) if (body[k] !== undefined) set[k] = body[k];
  for (const k of ['purchaseDate', 'warrantyUntil']) if (body[k] !== undefined) set[k] = parseDate(body[k], k);
  if (body.cost !== undefined) set.cost = Math.max(0, Math.round(Number(body.cost) || 0));
  let a;
  if (id) {
    a = await Asset.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'asset') }, { $set: set }, { returnDocument: 'after', runValidators: true }).lean();
    if (!a) throw httpError(404, 'Asset not found');
  } else {
    const seq = await SisCounter.next(tenantId, 'asset:tag');
    a = (await Asset.create({ rootAccountId: tenantId, accountId: tenantId, ...set, tag: `AST/${String(seq).padStart(4, '0')}` })).toObject();
  }
  await audit(ctx, tenantId, 'sis.asset', a._id, id ? 'sis.assets.changed' : 'sis.assets.added', { tag: a.tag, status: a.status });
  return a;
}

async function listRequests(ctx, { status, mine } = {}) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (!isOffice(ctx) || mine) filter.requestedBy = oid(ctx.actorId);
  if (status) filter.status = String(status);
  const rows = await PurchaseRequest.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const users = await User.find({ _id: { $in: rows.flatMap((r) => [r.requestedBy, r.decidedBy].filter(Boolean)) } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const uMap = new Map(users.map((u) => [String(u._id), name(u)]));
  return rows.map((r) => ({ ...r, requestedByName: uMap.get(String(r.requestedBy)) || '', decidedByName: r.decidedBy ? uMap.get(String(r.decidedBy)) || '' : '' }));
}

async function createRequest(ctx, body = {}) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const lines = (Array.isArray(body.lines) ? body.lines : []).map((l) => ({
    itemId: l.itemId && mongoose.Types.ObjectId.isValid(String(l.itemId)) ? new mongoose.Types.ObjectId(String(l.itemId)) : null,
    name: l.name,
    qty: Number(l.qty),
    unitCost: Math.max(0, Math.round(Number(l.unitCost) || 0)),
  }));
  if (lines.some((l) => l.itemId)) {
    const n = await InventoryItem.countDocuments({ rootAccountId: tenantId, _id: { $in: lines.filter((l) => l.itemId).map((l) => l.itemId) } });
    if (n !== new Set(lines.filter((l) => l.itemId).map((l) => String(l.itemId))).size) throw httpError(400, 'Unknown stock item');
  }
  const total = Math.round(lines.reduce((s, l) => s + (Number.isFinite(l.qty) ? l.qty : 0) * l.unitCost, 0));
  const seq = await SisCounter.next(tenantId, 'purchase:request');
  const pr = await PurchaseRequest.create({ rootAccountId: tenantId, accountId: tenantId, number: `PR/${String(seq).padStart(4, '0')}`, title: body.title, reason: body.reason, lines, total, requestedBy: ctx.actorId });
  const admins = await User.find({ rootAccountId: tenantId, role: 'admin' }).select('_id').setOptions({ skipTenantScope: true }).lean();
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    for (const a of admins) if (String(a._id) !== String(ctx.actorId)) await createNotification(a._id, { type: 'system', title: `Purchase request ${pr.number}`, message: `${pr.title}: please approve or reject.`, link: '/registrar/stores' });
  } catch (err) {
    console.warn('Purchase notification not sent:', err.message);
  }
  return pr.toObject();
}

const PR_STEPS = { approve: ['pending', 'approved'], reject: ['pending', 'rejected'], order: ['approved', 'ordered'], receive: ['ordered', 'received'] };

async function moveRequest(ctx, id, { step, note, vendor } = {}) {
  const rule = PR_STEPS[step];
  if (!rule) throw httpError(400, 'Invalid step');
  if ((step === 'approve' || step === 'reject') && !isAdmin(ctx)) throw httpError(403, 'Only the school admin approves purchases', 'ADMIN_ONLY');
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const pr = await PurchaseRequest.findOneAndUpdate(
    { rootAccountId: tenantId, _id: oid(id, 'request'), status: rule[0] },
    {
      $set: {
        status: rule[1],
        ...(step === 'approve' || step === 'reject' ? { decidedBy: ctx.actorId, decidedAt: new Date(), decisionNote: note || '' } : {}),
        ...(step === 'order' && vendor ? { vendor } : {}),
        ...(step === 'receive' ? { receivedAt: new Date() } : {}),
      },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!pr) {
    const cur = await PurchaseRequest.findOne({ rootAccountId: tenantId, _id: oid(id, 'request') }).select('status').lean();
    if (!cur) throw httpError(404, 'Request not found');
    throw httpError(409, `This request is ${cur.status}`, 'WRONG_STATUS');
  }
  if (step === 'receive') {
    for (const l of pr.lines.filter((x) => x.itemId)) await moveStock(ctx, l.itemId, { qty: l.qty, kind: 'received', note: pr.number });
  }
  await audit(ctx, tenantId, 'sis.purchase', pr._id, `sis.purchase.${step}`, { number: pr.number, total: pr.total }, step === 'approve' ? 'warning' : 'info');
  if (step !== 'receive') {
    try {
      const { createNotification } = require('../notification/notificationCreate.service');
      await createNotification(pr.requestedBy, { type: 'system', title: `Purchase request ${pr.number} ${rule[1]}`, message: note || pr.title, link: '/stores' });
    } catch (err) {
      console.warn('Purchase notification not sent:', err.message);
    }
  }
  return pr;
}

// ═════════ Parent view ═════════

async function parentCampus(ctx, studentId) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student } = await myChild(ctx, studentId);
  const a = await HostelAllocation.findOne({ rootAccountId: tenantId, studentId: student._id, active: true }).lean();
  let hostel = null;
  if (a) {
    const h = await Hostel.findOne({ rootAccountId: tenantId, _id: a.hostelId }).lean();
    const room = h?.rooms.find((r) => String(r._id) === String(a.roomId));
    const day = new Date(Date.now() + 5.5 * 3600000).getUTCDay();
    hostel = h && {
      name: h.name,
      wardenName: h.wardenName,
      wardenPhone: h.wardenPhone,
      room: room?.number || '',
      bed: a.bed,
      todayMenu: h.menu.filter((m) => m.day === day),
      leaves: await HostelLeave.find({ rootAccountId: tenantId, studentId: student._id }).sort({ from: -1 }).limit(20).select('from to reason status leftAt returnedAt').lean(),
    };
  }
  const rules = await librarySettings(tenantId);
  const libLoans = await LibraryLoan.find({ rootAccountId: tenantId, studentId: student._id, $or: [{ returnedAt: null }, { fine: { $gt: 0 }, finePaid: false, fineWaivedReason: '' }] }).sort({ dueAt: 1 }).lean();
  const books = await LibraryBook.find({ rootAccountId: tenantId, _id: { $in: libLoans.map((l) => l.bookId) } }).select('title').lean();
  const bMap = new Map(books.map((b) => [String(b._id), b.title]));
  return {
    hostel,
    library: libLoans.map((l) => ({ _id: l._id, title: bMap.get(String(l.bookId)) || '', dueAt: l.dueAt, returnedAt: l.returnedAt, fine: l.returnedAt ? l.fine : lateFine(l, rules) })),
  };
}

async function parentRequestLeave(ctx, studentId, body = {}) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student } = await myChild(ctx, studentId);
  const l = await createLeave(tenantId, student._id, body, ctx.actorId, true);
  return l.toObject();
}

module.exports = {
  listHostels,
  saveHostel,
  hostelRooms,
  giveBed,
  freeBed,
  leaveList,
  wardenLeave,
  moveLeave,
  librarySettings: async (ctx) => librarySettings(tenantOf(ctx)),
  saveLibrarySettings,
  searchBooks,
  saveBook,
  addCopies,
  setCopyStatus,
  issueBook,
  returnBook,
  renewBook,
  settleFine,
  loans,
  myLibrary,
  listItems,
  saveItem,
  moveStock,
  itemHistory,
  listAssets,
  saveAsset,
  listRequests,
  createRequest,
  moveRequest,
  parentCampus,
  parentRequestLeave,
};
