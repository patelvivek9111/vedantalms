/**
 * Students who can sign in but have no student record. Fees, attendance and year end all work from
 * the record, so the Office lists these students and creates their records together. Their login,
 * courses and grades are not touched; the new record only points at the login.
 */
const User = require('../../models/user.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const people = require('./people.service');
const college = require('./college.service');

const MAX_AT_ONCE = 200;
const ANY_CASE = { locale: 'en', strength: 2 };
const FIELDS = 'firstName lastName email accountStatus studentProfile';

const text = (v) => String(v || '').trim();
const low = (v) => text(v).toLowerCase();
/** A login must have a last name, so a student with only one name is stored as "-". */
const lastNameOf = (user) => (text(user.lastName) === '-' ? '' : text(user.lastName));
const nameOf = (p) => low(`${text(p.firstName)} ${lastNameOf(p)}`);

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return ctx.tenantId;
}

async function withoutRecord(tenantId) {
  const linked = await StudentRecord.distinct('userId', { rootAccountId: tenantId, userId: { $type: 'objectId' } });
  return { rootAccountId: tenantId, role: 'student', isTestStudent: { $ne: true }, _id: { $nin: linked } };
}

/**
 * Records with no login that may already be these students. The same email or admission number is
 * the same student, so a second record is refused. The same name is only a warning.
 */
async function likelyRecords(tenantId, users) {
  const found = new Map();
  if (!users.length) return found;
  const emails = users.map((u) => low(u.email)).filter(Boolean);
  const numbers = users.map((u) => text(u.studentProfile?.admissionNumber)).filter(Boolean);
  const records = await StudentRecord.find({
    rootAccountId: tenantId,
    userId: null,
    $or: [
      { 'contact.email': { $in: emails } },
      { admissionNumber: { $in: numbers } },
      ...users.map((u) => ({ firstName: text(u.firstName), lastName: { $in: [lastNameOf(u), text(u.lastName)] } })),
    ],
  })
    .collation(ANY_CASE)
    .select('firstName lastName admissionNumber contact.email')
    .lean();
  for (const u of users) {
    const number = low(u.studentProfile?.admissionNumber);
    const same = records.find((r) => (r.contact?.email && low(r.contact.email) === low(u.email)) || (number && low(r.admissionNumber) === number));
    const match = same || records.find((r) => nameOf(r) === nameOf(u));
    if (match) found.set(String(u._id), { recordId: match._id, admissionNumber: match.admissionNumber, sure: Boolean(same) });
  }
  return found;
}

async function list(ctx, query = {}) {
  const tenantId = tenantOf(ctx);
  const filter = await withoutRecord(tenantId);
  const terms = text(query.search).slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 6);
  if (terms.length) {
    filter.$and = terms.map((term) => {
      const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      return { $or: [{ firstName: rx }, { lastName: rx }, { email: rx }, { 'studentProfile.admissionNumber': rx }] };
    });
  }
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const [users, total] = await Promise.all([
    User.find(filter).select(FIELDS).sort({ firstName: 1, lastName: 1, _id: 1 }).collation(ANY_CASE).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const matches = await likelyRecords(tenantId, users);
  return {
    data: users.map((u) => ({
      _id: u._id,
      firstName: u.firstName,
      lastName: lastNameOf(u),
      email: u.email,
      admissionNumber: text(u.studentProfile?.admissionNumber),
      suspended: u.accountStatus === 'suspended',
      match: matches.get(String(u._id)) || null,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/** What the login already knows about the student. The number is kept unless another student has it. */
async function recordFrom(tenantId, user) {
  const p = user.studentProfile || {};
  const number = text(p.admissionNumber);
  const taken = number && (await StudentRecord.exists({ rootAccountId: tenantId, admissionNumber: number }));
  const address = Object.fromEntries(['line1', 'line2', 'city', 'state', 'pincode', 'country'].filter((k) => text(p.address?.[k])).map((k) => [k, text(p.address[k])]));
  return {
    userId: user._id,
    admissionNumber: taken ? '' : number,
    firstName: text(user.firstName),
    lastName: lastNameOf(user),
    contact: { email: low(user.email) },
    ...(p.dateOfBirth ? { dateOfBirth: p.dateOfBirth } : {}),
    ...(Object.keys(address).length ? { address } : {}),
  };
}

async function createRecords(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const userIds = [...new Set((Array.isArray(body.userIds) ? body.userIds : []).map(String))];
  if (!userIds.length) throw httpError(400, 'Choose at least one student', 'STUDENTS_REQUIRED');
  if (userIds.length > MAX_AT_ONCE) throw httpError(400, `Choose up to ${MAX_AT_ONCE} students at a time`, 'TOO_MANY');
  if (userIds.some((id) => !/^[a-f\d]{24}$/i.test(id))) throw httpError(400, 'Invalid student');

  const semester = Number(body.semester) || 0;
  const place = { classLevel: text(body.classLevel), section: text(body.section) };
  if (body.programId) Object.assign(place, { programId: String(body.programId), college: { semester } });
  if (body.programId && !semester) throw httpError(400, 'Choose a semester', 'BAD_SEMESTER');
  // A wrong programme or semester stops everything here, before the first record exists.
  if (body.programId) await college.checkPlace(tenantId, place);

  const base = await withoutRecord(tenantId);
  const users = await User.find({ $and: [base, { _id: { $in: userIds } }] }).select(FIELDS).lean();
  const matches = await likelyRecords(tenantId, users);
  const created = [];
  const skipped = [];
  // One at a time, so admission numbers follow the order on screen.
  for (const id of userIds) {
    const user = users.find((u) => String(u._id) === id);
    const match = matches.get(id);
    const name = user ? `${text(user.firstName)} ${lastNameOf(user)}`.trim() : 'A student';
    if (!user) skipped.push({ userId: id, name, reason: 'already has a record, or is not a student here any more' });
    else if (user.accountStatus === 'suspended') skipped.push({ userId: id, name, reason: 'their login is suspended' });
    else if (match?.sure) skipped.push({ userId: id, name, reason: `already has record ${match.admissionNumber}, which has no login linked` });
    else {
      try {
        const fields = await recordFrom(tenantId, user);
        const batch = text(user.studentProfile?.batch).slice(0, 20);
        if (place.college && batch) fields.college = { ...place.college, batch };
        const record = await people.createStudent(ctx, { ...place, ...fields });
        created.push({ userId: id, recordId: record._id, name, admissionNumber: record.admissionNumber });
      } catch (err) {
        if (!err.status && err.name !== 'ValidationError') console.error('Student record from login failed:', err.message);
        skipped.push({ userId: id, name, reason: err.status || err.name === 'ValidationError' ? err.message : 'something went wrong, please try again' });
      }
    }
  }
  return { created, skipped };
}

module.exports = { list, createRecords };
