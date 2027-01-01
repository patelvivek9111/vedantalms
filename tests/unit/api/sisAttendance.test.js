// SIS daily attendance: registers, who may mark, corrections, parent alerts, leave and reports.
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
const DOMAIN = '@sisattend.example.com';
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
// The tests also mark days up to 20 days back. In January those are still in the year before.
const START = Number(daysAgo(20).slice(0, 4));
const YEAR = `${START}-${String((START + 1) % 100).padStart(2, '0')}`;

let app;
let User;
let Notification;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put') };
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
  Notification = require('../../../models/notification.model');
  models = {
    ClassGroup: require('../../../models/sis/classGroup.model'),
    StudentRecord: require('../../../models/sis/studentRecord.model'),
    Guardian: require('../../../models/sis/guardian.model'),
    GuardianLink: require('../../../models/sis/guardianLink.model'),
    DailyAttendance: require('../../../models/sis/dailyAttendance.model'),
    LeaveRequest: require('../../../models/sis/leaveRequest.model'),
  };
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisattend\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.ct = await makeUser('classteacher', 'teacher');
  u.other = await makeUser('otherteacher', 'teacher');
  u.parent = await makeUser('parentuser', 'parent');
  u.student = await makeUser('studentuser', 'student');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisattend\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const cls = await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '7', section: 'A', classTeacherId: u.ct.user._id });
  const s = [];
  for (const [i, n] of ['Asha', 'Bilal', 'Chitra'].entries()) {
    s.push(await models.StudentRecord.create({ ...t, admissionNumber: `A-${i}`, firstName: n, classLevel: '7', section: 'A', rollNumber: String(i + 1) }));
  }
  const g = await models.Guardian.create({ ...t, firstName: 'Mom', userId: u.parent.user._id });
  await models.GuardianLink.create({ ...t, studentId: s[1]._id, guardianId: g._id, relationship: 'mother' });
  return { cls, s };
}

describe('SIS attendance', () => {
  it('offers a subject teacher only the periods they teach, by name', async () => {
    const { cls } = await setup();
    const t = { rootAccountId: rootA._id, accountId: rootA._id };
    const extra = [require('../../../models/sis/classSubject.model'), require('../../../models/sis/timetableSlot.model'), require('../../../models/sis/bellSchedule.model')];
    await Promise.all(extra.map((m) => m.deleteMany({ rootAccountId: rootA._id })));
    const [Subject, Slot, Bell] = extra;
    const period = (index, label, isBreak = false) => ({ index, label, start: '08:00', end: '08:40', isBreak });
    await Bell.create({ ...t, name: 'Day', isDefault: true, periods: [period(0, 'Period 1'), period(1, 'Break', true), period(2, 'Period 2')] });
    const subject = await Subject.create({ ...t, academicYear: YEAR, classGroupId: cls._id, subject: 'Science', teacherId: u.other.user._id });
    await Slot.create({ ...t, academicYear: YEAR, classGroupId: cls._id, day: 3, periodIndex: 2, classSubjectId: subject._id, teacherId: u.other.user._id });

    const own = (await as(u.other.token).get('/api/sis/attendance/my-classes')).body.data[0];
    expect(own.wholeDay).toBe(false);
    expect(own.periods).toEqual([{ index: 2, label: 'Period 2', days: [3] }]);
    const whole = (await as(u.ct.token).get('/api/sis/attendance/my-classes')).body.data[0];
    expect(whole.wholeDay).toBe(true);
    expect(whole.periods.map((p) => p.label)).toEqual(['Period 1', 'Period 2']);
    await Promise.all(extra.map((m) => m.deleteMany({ rootAccountId: rootA._id })));
  });

  it('lets the class teacher take the register, alerts parents once, and records corrections', async () => {
    const { cls, s } = await setup();
    const mine = (await as(u.ct.token).get('/api/sis/attendance/my-classes')).body.data;
    expect(mine).toHaveLength(1);
    expect(mine[0].isClassTeacher).toBe(true);
    expect((await as(u.other.token).get('/api/sis/attendance/my-classes')).body.data).toHaveLength(0);

    const reg = await as(u.ct.token).get(`/api/sis/attendance/classes/${cls._id}`);
    expect(reg.status).toBe(200);
    expect(reg.body.data.students.map((x) => x.firstName)).toEqual(['Asha', 'Bilal', 'Chitra']);
    expect(reg.body.data.marked).toBe(false);

    const entries = [
      { studentId: s[0]._id, status: 'present' },
      { studentId: s[1]._id, status: 'absent' },
      { studentId: s[2]._id, status: 'late' },
    ];
    const saved = await as(u.ct.token).put(`/api/sis/attendance/classes/${cls._id}`).send({ entries });
    expect(saved.status).toBe(200);
    expect(saved.body.data.counts.absent).toBe(1);
    expect(saved.body.data.parentsAlerted).toBe(1);
    expect(await Notification.countDocuments({ user: u.parent.user._id })).toBe(1);

    // Saving again does not re-alert the same absence.
    const again = await as(u.ct.token).put(`/api/sis/attendance/classes/${cls._id}`).send({ entries: [{ studentId: s[2]._id, status: 'present' }] });
    expect(again.body.data.parentsAlerted).toBe(0);
    const doc = await models.DailyAttendance.findOne({ classGroupId: cls._id });
    expect(doc.entries).toHaveLength(3);
    expect(doc.revisions).toHaveLength(1);
    expect(doc.revisions[0].changes).toBe(1);

    const report = (await as(u.office.token).get('/api/sis/attendance/today')).body.data;
    expect(report.classes[0].marked).toBe(true);
    expect(report.absentees.map((x) => x.firstName)).toEqual(['Bilal']);
  });

  it('keeps other teachers, students and parents out, and blocks bad input', async () => {
    const { cls, s } = await setup();
    expect((await as(u.other.token).get(`/api/sis/attendance/classes/${cls._id}`)).status).toBe(403);
    expect((await as(u.other.token).put(`/api/sis/attendance/classes/${cls._id}`).send({ entries: [{ studentId: s[0]._id, status: 'present' }] })).status).toBe(403);
    for (const who of ['student', 'parent']) {
      expect((await as(u[who].token).get(`/api/sis/attendance/classes/${cls._id}`)).status).toBe(403);
    }
    expect((await as(u.ct.token).get('/api/sis/attendance/today')).status).toBe(403);
    expect((await as(u.ct.token).get('/api/sis/attendance/low')).status).toBe(403);

    const put = (body) => as(u.ct.token).put(`/api/sis/attendance/classes/${cls._id}`).send(body);
    expect((await put({ entries: [{ studentId: s[0]._id, status: 'sleeping' }] })).status).toBe(400);
    expect((await put({ entries: [{ studentId: new mongoose.Types.ObjectId(), status: 'present' }] })).status).toBe(400);
    expect((await put({ date: '2999-01-01', entries: [{ studentId: s[0]._id, status: 'present' }] })).status).toBe(400);
    const old = await put({ date: daysAgo(20), entries: [{ studentId: s[0]._id, status: 'present' }] });
    expect(old.status).toBe(403);
    // The Office can correct older days.
    expect((await as(u.office.token).put(`/api/sis/attendance/classes/${cls._id}`).send({ date: daysAgo(20), entries: [{ studentId: s[0]._id, status: 'present' }] })).status).toBe(200);
  });

  it('never reads or writes another school’s classes or students', async () => {
    await setup();
    const otherRoot = new mongoose.Types.ObjectId();
    const t = { rootAccountId: otherRoot, accountId: otherRoot };
    const foreignClass = await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '7', section: 'A' });
    const foreignStudent = await models.StudentRecord.create({ ...t, admissionNumber: 'X-1', firstName: 'Foreign', classLevel: '7', section: 'A' });
    await models.DailyAttendance.create({ ...t, classGroupId: foreignClass._id, academicYear: YEAR, date: new Date(`${today()}T00:00:00Z`), period: -1, entries: [{ studentId: foreignStudent._id, status: 'absent' }], markedBy: new mongoose.Types.ObjectId() });

    expect((await as(u.office.token).get(`/api/sis/attendance/classes/${foreignClass._id}`)).status).toBe(404);
    expect((await as(u.office.token).put(`/api/sis/attendance/classes/${foreignClass._id}`).send({ entries: [{ studentId: foreignStudent._id, status: 'present' }] })).status).toBe(404);
    expect((await as(u.office.token).get(`/api/sis/attendance/students/${foreignStudent._id}`)).status).toBe(404);
    expect((await as(u.office.token).post('/api/sis/attendance/leave').send({ studentId: foreignStudent._id, fromDate: today(), reason: 'x' })).status).toBe(404);
    const day = (await as(u.office.token).get('/api/sis/attendance/today')).body.data;
    expect(day.absentees).toHaveLength(0);
    expect(day.classes).toHaveLength(1);
    const low = (await as(u.office.token).get('/api/sis/attendance/low')).body.data;
    expect(low.find((r) => String(r.studentId) === String(foreignStudent._id))).toBeUndefined();
  });

  it('handles leave: parent request, class teacher decision, register pre-fill', async () => {
    const { cls, s } = await setup();
    // Parents cannot reach staff routes yet (parent app comes next); the Office records leave for them.
    const byOffice = await as(u.office.token).post('/api/sis/attendance/leave').send({ studentId: s[0]._id, fromDate: today(), reason: 'Fever', type: 'sick' });
    expect(byOffice.status).toBe(201);
    expect(byOffice.body.data.status).toBe('approved');
    expect((await as(u.other.token).post('/api/sis/attendance/leave').send({ studentId: s[0]._id, fromDate: today(), reason: 'x' })).status).toBe(403);

    const pending = await models.LeaveRequest.create({
      rootAccountId: rootA._id, accountId: rootA._id, studentId: s[2]._id, fromDate: new Date(`${today()}T00:00:00Z`), toDate: new Date(`${today()}T00:00:00Z`), reason: 'Wedding', requestedBy: u.parent.user._id,
    });
    expect((await as(u.other.token).patch(`/api/sis/attendance/leave/${pending._id}`).send({ status: 'approved' })).status).toBe(403);
    const list = (await as(u.ct.token).get('/api/sis/attendance/leave?status=pending')).body.data;
    expect(list).toHaveLength(1);
    expect((await as(u.ct.token).patch(`/api/sis/attendance/leave/${pending._id}`).send({ status: 'approved' })).status).toBe(200);
    expect((await as(u.ct.token).patch(`/api/sis/attendance/leave/${pending._id}`).send({ status: 'rejected' })).status).toBe(409);

    const reg = (await as(u.ct.token).get(`/api/sis/attendance/classes/${cls._id}`)).body.data;
    expect(reg.students.filter((x) => x.status === 'leave').map((x) => x.firstName)).toEqual(['Asha', 'Chitra']);
  });

  it('reports the month register and students under 75%', async () => {
    const { cls, s } = await setup();
    const mark = (date, statuses) =>
      as(u.office.token).put(`/api/sis/attendance/classes/${cls._id}`).send({ date, entries: s.map((x, i) => ({ studentId: x._id, status: statuses[i] })) });
    // Four past days so no alerts fire; Bilal is present 1 of 4, Chitra half days.
    await mark(daysAgo(1), ['present', 'absent', 'half_day']);
    await mark(daysAgo(2), ['present', 'absent', 'present']);
    await mark(daysAgo(3), ['present', 'present', 'excused']);
    await mark(daysAgo(4), ['late', 'leave', 'present']);

    const low = (await as(u.office.token).get('/api/sis/attendance/low')).body.data;
    expect(low.map((r) => r.student.firstName)).toEqual(['Bilal']);
    expect(low[0].percent).toBe(25);

    const summary = (await as(u.office.token).get(`/api/sis/attendance/students/${s[2]._id}`)).body.data;
    expect(summary.daysCounted).toBe(3);
    expect(summary.percent).toBe(83.3);
    const away = (await as(u.office.token).get(`/api/sis/attendance/students/${s[1]._id}`)).body.data;
    expect(away.months.map((m) => m.month)).toEqual([...new Set([4, 3, 2, 1].map((n) => daysAgo(n).slice(0, 7)))]);
    expect(away.months.reduce((n, m) => n + m.counts.absent, 0)).toBe(2);
    expect(away.months.reduce((n, m) => n + m.daysCounted, 0)).toBe(4);

    const month = (await as(u.ct.token).get(`/api/sis/attendance/classes/${cls._id}/month?month=${daysAgo(1).slice(0, 7)}`));
    expect(month.status).toBe(200);
    expect(month.body.data.rows).toHaveLength(3);
    expect((await as(u.other.token).get(`/api/sis/attendance/classes/${cls._id}/month`)).status).toBe(403);
  });
});
