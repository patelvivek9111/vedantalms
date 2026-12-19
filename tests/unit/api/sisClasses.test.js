// SIS classes, subjects, bell schedule, timetable (manual + generated) and substitutions.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sisclasses.example.com';
const YEAR = '2027-28';

let app;
let User;
let models;
let rootA;
let office;
const teachers = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
};

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = {
    ClassGroup: require('../../../models/sis/classGroup.model'),
    ClassSubject: require('../../../models/sis/classSubject.model'),
    BellSchedule: require('../../../models/sis/bellSchedule.model'),
    TimetableSlot: require('../../../models/sis/timetableSlot.model'),
    Substitution: require('../../../models/sis/substitution.model'),
    StudentRecord: require('../../../models/sis/studentRecord.model'),
  };
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisclasses\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  office = (await makeUser('office', 'registrar')).token;
  for (const n of ['maths', 'english', 'science', 'spare']) teachers[n] = await makeUser(n, 'teacher');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisclasses\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

async function setup() {
  const bell = await as(office).post('/api/sis/bell-schedules').send({
    name: 'Main', days: [1, 2, 3],
    periods: [
      { index: 0, start: '08:00', end: '08:40' },
      { index: 1, start: '08:40', end: '09:20' },
      { index: 2, start: '09:20', end: '09:40', isBreak: true, label: 'Break' },
      { index: 3, start: '09:40', end: '10:20' },
    ],
  });
  expect(bell.status).toBe(201);
  expect(bell.body.data.isDefault).toBe(true);
  const bulk = await as(office).post('/api/sis/classes/bulk').send({ academicYear: YEAR, classLevels: ['6'], sections: ['a', 'b'] });
  expect(bulk.body.data.created).toBe(2);
  const list = (await as(office).get(`/api/sis/classes?academicYear=${YEAR}`)).body.data;
  return { bell: bell.body.data, a: list.find((c) => c.section === 'A'), b: list.find((c) => c.section === 'B') };
}

describe('classes and subjects', () => {
  it('creates sections, counts students, sets a class teacher and lists the roster', async () => {
    const { a } = await setup();
    expect(a.label).toBe('6-A');
    await models.StudentRecord.create([
      { admissionNumber: '1', firstName: 'Asha', classLevel: '6', section: 'A', rollNumber: '2', rootAccountId: rootA._id },
      { admissionNumber: '2', firstName: 'Ravi', classLevel: '6', section: 'A', rollNumber: '1', rootAccountId: rootA._id },
      { admissionNumber: '3', firstName: 'Left', classLevel: '6', section: 'A', status: 'withdrawn', rootAccountId: rootA._id },
    ]);
    await as(office).patch(`/api/sis/classes/${a._id}`).send({ classTeacherId: teachers.maths.user._id, room: '101' });
    const list = (await as(office).get(`/api/sis/classes?academicYear=${YEAR}`)).body.data;
    expect(list.find((c) => c._id === a._id)).toMatchObject({ studentCount: 2, classTeacherName: 'maths T', room: '101' });
    const roster = (await as(office).get(`/api/sis/classes/${a._id}/roster`)).body.data.students;
    expect(roster.map((s) => s.firstName)).toEqual(['Ravi', 'Asha']);

    expect((await as(office).post('/api/sis/classes').send({ academicYear: YEAR, classLevel: '6', section: 'a' })).status).toBe(409);
    const notTeacher = await as(office).patch(`/api/sis/classes/${a._id}`).send({ classTeacherId: new mongoose.Types.ObjectId() });
    expect(notTeacher.status).toBe(400);
  });

  it('archives a class that has attendance instead of deleting it, and deletes an empty one', async () => {
    const { a, b } = await setup();
    const DailyAttendance = require('../../../models/sis/dailyAttendance.model');
    await DailyAttendance.deleteMany({});
    await DailyAttendance.create({
      classGroupId: a._id, academicYear: YEAR, date: new Date('2027-07-01'), entries: [{ studentId: new mongoose.Types.ObjectId(), status: 'present' }],
      markedBy: teachers.maths.user._id, rootAccountId: rootA._id, accountId: rootA._id,
    });
    const kept = await as(office).delete(`/api/sis/classes/${a._id}`);
    expect(kept.status).toBe(200);
    expect(kept.body.data).toMatchObject({ removed: false, archived: true });
    expect(await models.ClassGroup.exists({ _id: a._id, active: false })).toBeTruthy();
    expect(await DailyAttendance.countDocuments({ classGroupId: a._id })).toBe(1);

    const gone = await as(office).delete(`/api/sis/classes/${b._id}`);
    expect(gone.body.data.removed).toBe(true);
    expect(await models.ClassGroup.exists({ _id: b._id })).toBeNull();
  });
});

describe('timetable', () => {
  it('places periods by hand and blocks teacher and room clashes and breaks', async () => {
    const { a, b } = await setup();
    const mathsA = (await as(office).post(`/api/sis/classes/${a._id}/subjects`).send({ subject: 'Maths', teacherId: teachers.maths.user._id, periodsPerWeek: 4 })).body.data;
    const mathsB = (await as(office).post(`/api/sis/classes/${b._id}/subjects`).send({ subject: 'Maths', teacherId: teachers.maths.user._id, periodsPerWeek: 4 })).body.data;

    expect((await as(office).put(`/api/sis/classes/${a._id}/timetable`).send({ day: 1, periodIndex: 0, classSubjectId: mathsA._id, room: 'Lab' })).status).toBe(200);
    const clash = await as(office).put(`/api/sis/classes/${b._id}/timetable`).send({ day: 1, periodIndex: 0, classSubjectId: mathsB._id });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('TEACHER_CLASH');
    expect(clash.body.message).toMatch(/6-A/);

    const eng = (await as(office).post(`/api/sis/classes/${b._id}/subjects`).send({ subject: 'English', teacherId: teachers.english.user._id })).body.data;
    const room = await as(office).put(`/api/sis/classes/${b._id}/timetable`).send({ day: 1, periodIndex: 0, classSubjectId: eng._id, room: 'Lab' });
    expect(room.body.code).toBe('ROOM_CLASH');
    const brk = await as(office).put(`/api/sis/classes/${b._id}/timetable`).send({ day: 1, periodIndex: 2, classSubjectId: eng._id });
    expect(brk.status).toBe(400);

    const tt = (await as(office).get(`/api/sis/classes/${a._id}/timetable`)).body.data;
    expect(tt.slots).toEqual([expect.objectContaining({ day: 1, periodIndex: 0, subject: 'Maths', teacherName: 'maths T', classLabel: '6-A' })]);

    // Moving Maths in 6-B to a teacher who is busy then is refused.
    await as(office).put(`/api/sis/classes/${b._id}/timetable`).send({ day: 1, periodIndex: 1, classSubjectId: mathsB._id });
    await as(office).put(`/api/sis/classes/${a._id}/timetable`).send({ day: 1, periodIndex: 1, classSubjectId: (await as(office).post(`/api/sis/classes/${a._id}/subjects`).send({ subject: 'Science', teacherId: teachers.science.user._id })).body.data._id });
    const move = await as(office).patch(`/api/sis/subjects/${mathsB._id}`).send({ teacherId: teachers.science.user._id });
    expect(move.status).toBe(409);
  });

  it('generates clash-free timetables that keep locked periods and report what does not fit', async () => {
    const { a, b } = await setup();
    const add = (cls, subject, teacher, n, maxPerDay = 2) =>
      as(office).post(`/api/sis/classes/${cls._id}/subjects`).send({ subject, teacherId: teachers[teacher].user._id, periodsPerWeek: n, maxPerDay });
    const mathsA = (await add(a, 'Maths', 'maths', 4)).body.data;
    await add(a, 'English', 'english', 3);
    await add(a, 'Science', 'science', 2);
    await add(b, 'Maths', 'maths', 4);
    await add(b, 'English', 'english', 3);
    await add(b, 'Science', 'science', 4); // 9 teaching cells per class; 6-B asks for 11

    await as(office).put(`/api/sis/classes/${a._id}/timetable`).send({ day: 3, periodIndex: 3, classSubjectId: mathsA._id, locked: true });
    const gen = await as(office).post('/api/sis/timetable/generate').send({ academicYear: YEAR });
    expect(gen.status).toBe(200);
    expect(gen.body.data.unplaced.length).toBeGreaterThan(0);
    expect(gen.body.data.unplaced.every((u) => u.classLabel === '6-B')).toBe(true);

    const slots = await models.TimetableSlot.find({}).lean();
    const teacherKeys = slots.filter((s) => s.teacherId).map((s) => `${s.teacherId}|${s.day}|${s.periodIndex}`);
    expect(new Set(teacherKeys).size).toBe(teacherKeys.length);
    expect(slots.some((s) => s.periodIndex === 2)).toBe(false);
    expect(slots.find((s) => s.locked && s.day === 3 && s.periodIndex === 3)).toBeTruthy();
    const mathsSlots = slots.filter((s) => String(s.classSubjectId) === String(mathsA._id));
    expect(mathsSlots).toHaveLength(4);
    const perDay = mathsSlots.reduce((m, s) => ({ ...m, [s.day]: (m[s.day] || 0) + 1 }), {});
    expect(Math.max(...Object.values(perDay))).toBeLessThanOrEqual(2);

    // Running it again keeps the result valid and the locked period.
    await as(office).post('/api/sis/timetable/generate').send({ academicYear: YEAR, classGroupIds: [a._id] });
    expect(await models.TimetableSlot.countDocuments({ classGroupId: a._id, locked: true })).toBe(1);
  });
});

describe('substitutions and teacher view', () => {
  it('lists cover needed, suggests free teachers, assigns cover and shows it to the substitute', async () => {
    const { a } = await setup();
    const maths = (await as(office).post(`/api/sis/classes/${a._id}/subjects`).send({ subject: 'Maths', teacherId: teachers.maths.user._id })).body.data;
    const eng = (await as(office).post(`/api/sis/classes/${a._id}/subjects`).send({ subject: 'English', teacherId: teachers.english.user._id })).body.data;
    const slot = (await as(office).put(`/api/sis/classes/${a._id}/timetable`).send({ day: 1, periodIndex: 0, classSubjectId: maths._id })).body.data;
    await as(office).put(`/api/sis/classes/${a._id}/timetable`).send({ day: 1, periodIndex: 1, classSubjectId: eng._id });

    const monday = '2027-06-07'; // a Monday
    const cover = (await as(office).get(`/api/sis/substitutions?date=${monday}&absentTeacherIds=${teachers.maths.user._id}`)).body.data;
    expect(cover.slots).toHaveLength(1);
    expect(cover.slots[0]).toMatchObject({ subject: 'Maths', substitution: null });

    const free = (await as(office).get(`/api/sis/substitutions/free-teachers?date=${monday}&periodIndex=0`)).body.data.map((t) => t.name);
    expect(free).toEqual(expect.arrayContaining(['science T', 'spare T', 'english T']));
    expect(free).not.toContain('maths T');

    const wrongDay = await as(office).post('/api/sis/substitutions').send({ date: '2027-06-08', timetableSlotId: slot._id, substituteTeacherId: teachers.spare.user._id });
    expect(wrongDay.status).toBe(400);
    const ok = await as(office).post('/api/sis/substitutions').send({ date: monday, timetableSlotId: slot._id, substituteTeacherId: teachers.spare.user._id, reason: 'Sick leave' });
    expect(ok.status).toBe(201);
    const after = (await as(office).get(`/api/sis/substitutions/free-teachers?date=${monday}&periodIndex=0`)).body.data.map((t) => t.name);
    expect(after).not.toContain('spare T');

    const mine = (await as(teachers.spare.token).get(`/api/sis/timetable/me?date=${monday}`)).body.data;
    expect(mine.cover).toEqual([expect.objectContaining({ subject: 'Maths', classLabel: '6-A', reason: 'Sick leave' })]);
    const mathsWeek = (await as(teachers.maths.token).get('/api/sis/timetable/me')).body.data;
    expect(mathsWeek.slots).toHaveLength(1);
  });

  it('keeps teachers out of office screens and other schools out entirely', async () => {
    const { a } = await setup();
    expect((await as(teachers.maths.token).get(`/api/sis/classes?academicYear=${YEAR}`)).status).toBe(403);
    // Other suites may leave their own staff in this school, so check ours are listed and the other school's are not.
    const elsewhere = new mongoose.Types.ObjectId();
    await User.create({ firstName: 'foreign', lastName: 'T', email: `foreign${DOMAIN}`, password: PW, role: 'teacher', rootAccountId: elsewhere, accountId: elsewhere });
    const names = (await as(office).get('/api/sis/teachers')).body.data.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['english T', 'maths T', 'science T', 'spare T']));
    expect(names).not.toContain('foreign T');
    expect((await as(teachers.maths.token).post('/api/sis/timetable/generate').send({ academicYear: YEAR })).status).toBe(403);
    const otherRoot = new mongoose.Types.ObjectId();
    const foreign = await models.ClassGroup.create({ academicYear: YEAR, classLevel: '9', rootAccountId: otherRoot });
    expect((await as(office).get(`/api/sis/classes/${foreign._id}/timetable`)).status).toBe(404);
    expect((await as(office).post(`/api/sis/classes/${foreign._id}/subjects`).send({ subject: 'X' })).status).toBe(404);
    const list = (await as(office).get('/api/sis/classes')).body.data;
    expect(list.map((c) => c._id)).toEqual(expect.arrayContaining([a._id]));
    expect(list.find((c) => c._id === String(foreign._id))).toBeUndefined();
    // The people routes on the same prefix still work.
    expect((await as(office).get('/api/sis/students')).status).toBe(200);
  });
});
