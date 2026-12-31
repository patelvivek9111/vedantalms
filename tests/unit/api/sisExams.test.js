// Exams: set-up, marks entry rights, report cards (CBSE grades, terms, co-scholastic), parent view, promotion.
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
const DOMAIN = '@sisexams.example.com';
const YEAR = '2027-28';

let app;
let User;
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
  models = {};
  for (const m of ['classGroup', 'classSubject', 'studentRecord', 'guardian', 'guardianLink', 'exam', 'examMark', 'reportCardSettings', 'termAssessment', 'promotionRecord', 'feeSettings', 'feeDemand', 'feeHold']) {
    models[m] = require(`../../../models/sis/${m}.model`);
  }
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisexams\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.maths = await makeUser('maths', 'teacher');
  u.english = await makeUser('english', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

// Leave no staff behind: other suites list every teacher in the school.
afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisexams\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

/** Class 9-A (class teacher: maths teacher). Maths and English. Asha (mother has the app) and Bilal. */
async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const cls = await models.classGroup.create({ ...t, academicYear: YEAR, classLevel: '9', section: 'A', classTeacherId: u.maths.user._id });
  const maths = await models.classSubject.create({ ...t, classGroupId: cls._id, subject: 'Mathematics', teacherId: u.maths.user._id });
  const english = await models.classSubject.create({ ...t, classGroupId: cls._id, subject: 'English', teacherId: u.english.user._id });
  const asha = await models.studentRecord.create({ ...t, admissionNumber: 'E-1', firstName: 'Asha', classLevel: '9', section: 'A', rollNumber: '1' });
  const bilal = await models.studentRecord.create({ ...t, admissionNumber: 'E-2', firstName: 'Bilal', classLevel: '9', section: 'A', rollNumber: '2' });
  const mom = await models.guardian.create({ ...t, firstName: 'Mom', userId: u.parent.user._id });
  await models.guardianLink.create({ ...t, studentId: asha._id, guardianId: mom._id, relationship: 'mother' });
  const o = as(u.office.token);
  const half = (await o.post('/api/sis/exams').send({ academicYear: YEAR, name: 'Half-yearly', term: 'Term 1', classLevels: ['9'], components: [{ label: 'Theory', maxMarks: 80 }, { label: 'Internal', maxMarks: 20 }], papers: [{ classLevel: '9', subject: 'Mathematics', date: '2027-09-20', start: '09:00', end: '12:00' }] })).body.data;
  const annual = (await o.post('/api/sis/exams').send({ academicYear: YEAR, name: 'Annual', term: 'Term 2', classLevels: ['9'], components: [{ label: 'Theory', maxMarks: 80 }, { label: 'Internal', maxMarks: 20 }] })).body.data;
  return { cls, maths, english, asha, bilal, half, annual };
}

const sheet = (rows) => ({ rows });
/** Year end for the class: `to` maps a first name to a next-year class label. */
async function yearEnd(cls, to, checked = true) {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const ids = {};
  for (const level of ['9', '10']) {
    const c = await models.classGroup.findOneAndUpdate({ ...t, academicYear: '2028-29', classLevel: level, section: 'A' }, {}, { upsert: true, returnDocument: 'after' });
    ids[level] = String(c._id);
  }
  const moves = Object.entries(to).map(([studentId, level]) => ({ studentId, to: ids[level] }));
  return as(u.office.token).post(`/api/sis/year-end/classes/${cls._id}`).send({ moves, checked });
}

describe('Exams and report cards', () => {
  it('lets only the subject teacher enter marks while the exam is open', async () => {
    const { maths, english, asha, half } = await setup();
    const m = as(u.maths.token);
    // Draft exams are invisible to teachers.
    expect((await m.get('/api/sis/exams')).body.data).toHaveLength(0);
    expect((await m.put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 70 } }]))).status).toBe(404);
    await as(u.office.token).post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    expect((await m.get('/api/sis/exams/my-sheets')).body.data.map((s) => s.subject)).toEqual(['Mathematics']);

    // Maths teacher cannot enter English; the class teacher can read it though.
    expect((await m.put(`/api/sis/exams/${half._id}/marks/${english._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 70 } }]))).body.code).toBe('NOT_YOUR_SUBJECT');
    expect((await m.get(`/api/sis/exams/${half._id}/marks/${english._id}`)).status).toBe(200);
    expect((await as(u.english.token).get(`/api/sis/exams/${half._id}/marks/${maths._id}`)).status).toBe(403);

    expect((await m.put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 90 } }]))).status).toBe(400);
    const saved = await m.put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 72, internal: 18 } }]));
    expect(saved.status).toBe(200);
    expect(saved.body.data.rows[0].total).toBe(90);

    await as(u.office.token).post(`/api/sis/exams/${half._id}/status`).send({ status: 'locked' });
    expect((await m.put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 10 } }]))).body.code).toBe('MARKS_CLOSED');
    const prog = (await as(u.office.token).get(`/api/sis/exams/${half._id}/progress`)).body.data.rows;
    expect(prog.find((r) => r.subject === 'Mathematics')).toMatchObject({ entered: 1, students: 2 });
    // Students and parents cannot reach staff exam routes.
    expect((await as(u.parent.token).get('/api/sis/exams')).status).toBe(403);
  });

  it('treats a cleared row as not entered, never as a zero', async () => {
    const { maths, asha, bilal, half } = await setup();
    const o = as(u.office.token);
    const url = `/api/sis/exams/${half._id}/marks/${maths._id}`;
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    await o.put(url).send(sheet([{ studentId: asha._id, marks: { theory: 7 } }, { studentId: bilal._id, marks: {}, remark: 'Ill' }]));
    const saved = (await o.put(url).send(sheet([{ studentId: asha._id, marks: {} }, { studentId: bilal._id, marks: {}, remark: 'Ill' }]))).body.data;
    expect(saved.rows.map((r) => r.total)).toEqual([null, null]);
    expect(await models.examMark.countDocuments({ studentId: asha._id })).toBe(0);
    expect((await o.get(`/api/sis/exams/${half._id}/progress`)).body.data.rows.find((r) => r.subject === 'Mathematics').entered).toBe(0);
    expect((await o.get(`/api/sis/students/${bilal._id}/report-card`)).body.data.overall.result).toBeNull();
  });

  it('builds a report card across terms with CBSE grades, co-scholastic and holistic records', async () => {
    const { cls, maths, english, asha, half, annual } = await setup();
    const o = as(u.office.token);
    for (const e of [half, annual]) await o.post(`/api/sis/exams/${e._id}/status`).send({ status: 'marks_open' });
    await as(u.maths.token).put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 72, internal: 18 } }]));
    await as(u.maths.token).put(`/api/sis/exams/${annual._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 64, internal: 16 } }]));
    await as(u.english.token).put(`/api/sis/exams/${half._id}/marks/${english._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 20, internal: 5 } }]));

    // Class teacher records co-scholastic and holistic progress; another teacher cannot.
    const body = { academicYear: YEAR, term: 'Term 1', coScholastic: { 'Work Education': 'A' }, holistic: { 'Cognitive development': 'proficient' }, teacherRemarks: 'Curious and kind.' };
    expect((await as(u.english.token).put(`/api/sis/students/${asha._id}/assessment`).send(body)).body.code).toBe('NOT_YOUR_CLASS');
    expect((await as(u.maths.token).put(`/api/sis/students/${asha._id}/assessment`).send({ ...body, coScholastic: { Painting: 'A' } })).status).toBe(400);
    expect((await as(u.maths.token).put(`/api/sis/students/${asha._id}/assessment`).send(body)).status).toBe(200);

    const rc = (await as(u.maths.token).get(`/api/sis/students/${asha._id}/report-card?academicYear=${YEAR}`)).body.data;
    expect(rc.terms).toEqual(['Term 1', 'Term 2']);
    const m = rc.rows.find((r) => r.subject === 'Mathematics');
    expect(m.terms.map((t) => t.percent)).toEqual([90, 80]);
    expect(m.percent).toBe(85);
    expect(m.grade).toBe('A2');
    const e = rc.rows.find((r) => r.subject === 'English');
    expect(e).toMatchObject({ percent: 25, grade: 'E', passed: false });
    expect(rc.overall).toMatchObject({ percent: 55, result: 'compartment', failedSubjects: 1 });
    expect(rc.assessments[0].coScholastic).toEqual({ 'Work Education': 'A' });
    expect((await as(u.english.token).get(`/api/sis/students/${asha._id}/report-card`)).status).toBe(403);
    const results = (await as(u.maths.token).get(`/api/sis/classes/${cls._id}/results`)).body.data.rows;
    expect(results.map((r) => r.student.firstName)).toEqual(['Asha', 'Bilal']);
  });

  it('shows parents only published results, and holds them for unpaid fees', async () => {
    const { maths, asha, half } = await setup();
    const o = as(u.office.token);
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    await as(u.maths.token).put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 72, internal: 18 } }]));
    const p = as(u.parent.token);
    expect((await p.get(`/api/parent/children/${asha._id}/report-card`)).body.data.rows).toHaveLength(0);
    expect((await p.get(`/api/parent/children/${asha._id}/date-sheet`)).body.data[0].papers[0].subject).toBe('Mathematics');
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'locked' });
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'published' });
    expect((await p.get(`/api/parent/children/${asha._id}/report-card`)).body.data.rows[0].percent).toBe(90);
    // Taking back published results is the admin's call.
    expect((await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'locked' })).status).toBe(403);

    // A fee hold keeps the report card from the parent.
    await models.feeHold.create({ rootAccountId: rootA._id, accountId: rootA._id, studentId: asha._id, action: 'hold', reason: 'Fees', by: u.admin.user._id });
    expect((await p.get(`/api/parent/children/${asha._id}/report-card`)).body.code).toBe('FEE_HOLD');
  });

  it('promotes the class, keeps detained students, and never touches another school', async () => {
    const { cls, maths, asha, bilal, half } = await setup();
    const o = as(u.office.token);
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    await as(u.maths.token).put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([
      { studentId: asha._id, marks: { theory: 72, internal: 18 } },
      { studentId: bilal._id, marks: { theory: 10, internal: 5 } },
    ]));
    const r = await yearEnd(cls, { [asha._id]: '10', [bilal._id]: '9' });
    expect(r.body.data.moved).toBe(2);
    // The class list for that year still has both, with the marks they got in it.
    const results = (await o.get(`/api/sis/classes/${cls._id}/results`)).body.data.rows;
    expect(results.map((x) => [x.student.firstName, x.percent])).toEqual([['Asha', 90], ['Bilal', 15]]);
    // Year end is the only way to promote.
    expect((await o.post(`/api/sis/classes/${cls._id}/promotion`).send({ moves: [] })).status).toBe(404);
    const after = await models.studentRecord.find({}).sort({ admissionNumber: 1 }).lean();
    expect(after.map((s) => s.classLevel)).toEqual(['10', '9']);
    // Asha's last year's report card still reads class 9.
    expect((await o.get(`/api/sis/students/${asha._id}/report-card?academicYear=${YEAR}`)).body.data.student.classLevel).toBe('9');

    const otherRoot = new mongoose.Types.ObjectId();
    const fc = await models.classGroup.create({ rootAccountId: otherRoot, accountId: otherRoot, academicYear: YEAR, classLevel: '9', section: 'A' });
    const fs = await models.studentRecord.create({ rootAccountId: otherRoot, accountId: otherRoot, admissionNumber: 'X', firstName: 'Foreign', classLevel: '9', section: 'A' });
    const fe = await models.exam.create({ rootAccountId: otherRoot, accountId: otherRoot, academicYear: YEAR, name: 'X', classLevels: ['9'], createdBy: u.office.user._id });
    expect((await o.get(`/api/sis/classes/${fc._id}/results`)).status).toBe(404);
    expect((await o.get(`/api/sis/students/${fs._id}/report-card`)).status).toBe(404);
    expect((await o.post(`/api/sis/exams/${fe._id}/status`).send({ status: 'marks_open' })).status).toBe(404);
    expect((await as(u.maths.token).get(`/api/sis/exams/${fe._id}/marks/${maths._id}`)).status).toBe(404);
  });
  it('shows last year’s card right after promotion, counts attendance from every section, and uses the school’s division marks', async () => {
    const { cls, maths, asha, half } = await setup();
    const t = { rootAccountId: rootA._id, accountId: rootA._id };
    const o = as(u.office.token);
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    await as(u.maths.token).put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 50, internal: 15 } }]));
    // Asha was in 9-B for part of the year.
    const DailyAttendance = require('../../../models/sis/dailyAttendance.model');
    const nineB = await models.classGroup.create({ ...t, academicYear: YEAR, classLevel: '9', section: 'B' });
    await DailyAttendance.create({ ...t, classGroupId: nineB._id, academicYear: YEAR, date: new Date('2027-07-01'), entries: [{ studentId: asha._id, status: 'absent' }], markedBy: u.office.user._id });
    await DailyAttendance.create({ ...t, classGroupId: cls._id, academicYear: YEAR, date: new Date('2027-08-01'), entries: [{ studentId: asha._id, status: 'present' }], markedBy: u.office.user._id });

    const set = await o.put('/api/sis/exam-settings').send({ format: 'state', divisions: { distinction: 80, first: 64, second: 50 } });
    expect(set.status).toBe(200);
    expect((await o.put('/api/sis/exam-settings').send({ divisions: { distinction: 40, first: 64, second: 50 } })).status).toBe(400);

    let rc = (await o.get(`/api/sis/students/${asha._id}/report-card?academicYear=${YEAR}`)).body.data;
    expect(rc.attendance.daysCounted).toBe(2);
    expect(rc.attendance.counts).toMatchObject({ present: 1, absent: 1 });
    expect(rc.overall.percent).toBe(65);
    expect(rc.overall.division).toBe('First division');

    // Promote to 10-A; next year's 10-A exists but has no exams yet.
    await yearEnd(cls, { [asha._id]: '10' });
    rc = (await o.get(`/api/sis/students/${asha._id}/report-card`)).body.data;
    expect(rc.academicYear).toBe(YEAR);
    expect(rc.student.classLevel).toBe('9');
    expect(rc.promotion).toMatchObject({ result: 'promoted', toClass: '10' });
    expect(rc.rows).toHaveLength(1);
  });

  it('lets a student open only their own report card, with published results only', async () => {
    const { maths, asha, bilal, half } = await setup();
    const o = as(u.office.token);
    const student = await makeUser('student', 'student');
    const s = as(student.token);
    expect((await s.get('/api/sis/exams/my-report-card')).body.code).toBe('NO_RECORD');
    await models.studentRecord.updateOne({ _id: asha._id }, { $set: { userId: student.user._id } });

    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'marks_open' });
    await as(u.maths.token).put(`/api/sis/exams/${half._id}/marks/${maths._id}`).send(sheet([{ studentId: asha._id, marks: { theory: 50, internal: 15 } }]));
    expect((await s.get('/api/sis/exams/my-report-card')).body.data.card.rows).toHaveLength(0);
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'locked' });
    await o.post(`/api/sis/exams/${half._id}/status`).send({ status: 'published' });

    const mine = await s.get('/api/sis/exams/my-report-card');
    expect(mine.status).toBe(200);
    expect(mine.body.data.card.student.firstName).toBe('Asha');
    expect(mine.body.data.card.overall.percent).toBe(65);
    expect(mine.body.data.years).toEqual([YEAR]);
    // Nobody else's, and staff keep their own page.
    expect((await s.get(`/api/sis/students/${bilal._id}/report-card`)).status).toBe(403);
    expect((await as(u.maths.token).get('/api/sis/exams/my-report-card')).status).toBe(403);
  });
});
