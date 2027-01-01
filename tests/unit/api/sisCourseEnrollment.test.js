// Class placement (school) and approved course choices (college) put students in the right courses.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siscourses.example.com';
// School years start in April.
const now = new Date();
const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
const yearFrom = (y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
const YEAR = yearFrom(start);
const NEXT = yearFrom(start + 1);

let app;
let User;
let M;
let rootA;
let office;
let teacher;
let n = 0;

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });
const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
};

async function makeUser(name, role) {
  const email = `${name}${(n += 1)}${DOMAIN}`;
  const user = await User.create({ firstName: name, lastName: 'T', email, password: PW, role, ...t() });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email, password: PW });
  return { user, token: res.body.token };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  M = {
    Course: require('../../../models/course.model'),
    Enrollment: require('../../../models/enrollment.model'),
    Term: require('../../../models/academicTerm.model'),
    Offering: require('../../../models/courseOffering.model'),
    Section: require('../../../models/courseSection.model'),
    Student: require('../../../models/sis/studentRecord.model'),
    Class: require('../../../models/sis/classGroup.model'),
    Subject: require('../../../models/sis/classSubject.model'),
    Promotion: require('../../../models/sis/promotionRecord.model'),
    Reg: require('../../../models/sis/courseRegistration.model'),
  };
  // One of Enrollment's older indexes is refused by MongoDB, so its init always fails.
  await Promise.all(Object.values(M).filter((m) => m !== M.Enrollment).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@siscourses\.example\.com$/i }), ...Object.values(M).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  office = as((await makeUser('office', 'registrar')).token);
  teacher = await makeUser('teacher', 'teacher');
});

afterEach(async () => {
  if (mongoose.connection.readyState !== 1) return;
  await Promise.all([User.deleteMany({ email: /@siscourses\.example\.com$/i }), ...Object.values(M).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const course = (title, extra = {}) => M.Course.create({ ...t(), title, description: title, instructor: teacher.user._id, published: true, ...extra });
const cls = (academicYear, classLevel, section) => M.Class.create({ ...t(), academicYear, classLevel, section });
const link = async (c, subject, lms) => (await office.post(`/api/sis/classes/${c._id}/subjects`).send({ subject, lmsCourseId: lms._id })).body.data;
const add = async (firstName, body = {}) => (await office.post('/api/sis/students').send({ firstName, classLevel: '8', section: 'A', ...body })).body.data;
/** { title: status } for one student. */
async function coursesOf(userId) {
  const rows = await M.Enrollment.find({ rootAccountId: rootA._id, studentId: userId }).populate('lmsCourseId', 'title').lean();
  return Object.fromEntries(rows.map((r) => [r.lmsCourseId.title, r.status]));
}
const roster = async (c) => (await M.Course.findById(c._id).lean()).students.map(String);

describe('Class placement', () => {
  it('enrolls the class when a subject gets a course, and a new student as soon as they have a login', async () => {
    const a = await makeUser('asha', 'student');
    const eight = await cls(YEAR, '8', 'A');
    const maths = await course('Maths 8A');
    await add('Asha', { userId: a.user._id });
    const late = await add('Bilal');
    const subject = await link(eight, 'Maths', maths);
    expect(await coursesOf(a.user._id)).toEqual({ 'Maths 8A': 'active' });
    expect((await office.get(`/api/sis/classes/${eight._id}/course-enrollment`)).body.data).toEqual({ courses: 1, students: 2, noLogin: 1, missing: 0 });

    const granted = await office.post(`/api/sis/students/${late._id}/login`).send({ email: `bilal${DOMAIN}` });
    expect(granted.status).toBeLessThan(300);
    expect(await roster(maths)).toHaveLength(2);

    // Another course for the subject moves the whole class over.
    const maths2 = await course('Maths new');
    await office.patch(`/api/sis/subjects/${subject._id}`).send({ lmsCourseId: maths2._id });
    expect(await coursesOf(a.user._id)).toEqual({ 'Maths 8A': 'dropped', 'Maths new': 'active' });
    expect(await roster(maths)).toEqual([]);
    expect(await roster(maths2)).toHaveLength(2);
  });

  it('changes courses with the section, and leaves alone what a person did by hand', async () => {
    const a = await makeUser('asha', 'student');
    const [A, B] = [await cls(YEAR, '8', 'A'), await cls(YEAR, '8', 'B')];
    const [mathsA, mathsB, art, club, sanskrit] = await Promise.all(['Maths A', 'Maths B', 'Art', 'Club', 'Sanskrit'].map((x) => course(x)));
    await link(A, 'Maths', mathsA);
    await link(A, 'Art', art);
    await link(A, 'Sanskrit', sanskrit);
    await link(B, 'Maths', mathsB);
    await link(B, 'Art', art);
    const s = await add('Asha', { userId: a.user._id });
    const { activateEnrollment, deactivateEnrollment } = require('../../../services/registrar/enrollmentWrite.service');
    await activateEnrollment({ course: club, studentId: a.user._id, source: 'teacher' });
    // Excused from Sanskrit by staff: placing the class again does not put them back.
    await deactivateEnrollment({ course: sanskrit, studentId: a.user._id, reason: 'Excused' });
    expect((await office.post(`/api/sis/classes/${A._id}/course-enrollment`)).body.data.missing).toBe(0);
    expect((await coursesOf(a.user._id)).Sanskrit).toBe('dropped');

    await office.patch(`/api/sis/students/${s._id}`).send({ section: 'B' });
    expect(await coursesOf(a.user._id)).toEqual({ 'Maths A': 'dropped', 'Maths B': 'active', Art: 'active', Club: 'active', Sanskrit: 'dropped' });
    await office.patch(`/api/sis/students/${s._id}`).send({ section: 'A' });
    expect(await coursesOf(a.user._id)).toMatchObject({ 'Maths A': 'active', 'Maths B': 'dropped', Art: 'active' });
  });

  it('ends the year as completed, starts next year’s courses, and puts everything back on undo', async () => {
    const [a, k] = [await makeUser('asha', 'student'), await makeUser('kabir', 'student')];
    const [eight, nine, eightNext] = [await cls(YEAR, '8', 'A'), await cls(NEXT, '9', 'A'), await cls(NEXT, '8', 'A')];
    const nineNow = await cls(YEAR, '9', 'A');
    const [m8, m9, m9old, m8next] = await Promise.all(['M8', 'M9', 'M9 old', 'M8 next'].map((x) => course(x)));
    await link(eight, 'Maths', m8);
    await link(nineNow, 'Maths', m9old);
    await link(eightNext, 'Maths', m8next);
    const [asha, kabir] = [await add('Asha', { userId: a.user._id }), await add('Kabir', { userId: k.user._id })];
    expect(await coursesOf(a.user._id)).toEqual({ M8: 'active' });

    const moved = await office.post(`/api/sis/year-end/classes/${eight._id}`).send({ moves: [{ studentId: asha._id, to: nine._id }, { studentId: kabir._id, to: eightNext._id }] });
    expect(moved.body.data.moved).toBe(2);
    // This year's 9-A has the same name, but it is not Asha's class.
    expect(await coursesOf(a.user._id)).toEqual({ M8: 'completed' });
    expect(await coursesOf(k.user._id)).toEqual({ M8: 'completed', 'M8 next': 'active' });
    await link(nine, 'Maths', m9);
    expect(await coursesOf(a.user._id)).toEqual({ M8: 'completed', M9: 'active' });

    expect((await office.post(`/api/sis/year-end/students/${asha._id}/undo`).send({ year: YEAR })).status).toBe(200);
    expect(await coursesOf(a.user._id)).toEqual({ M8: 'active', M9: 'dropped' });
  });
});

describe('Joining and leaving', () => {
  it('uses next year’s class for a child admitted early, and gives a returning student their courses back', async () => {
    const [early, back] = [await makeUser('early', 'student'), await makeUser('back', 'student')];
    const [now, later] = [await cls(YEAR, '8', 'A'), await cls(NEXT, '8', 'A')];
    await link(now, 'Maths', await course('This year'));
    await link(later, 'Maths', await course('Next year'));
    const people = require('../../../services/sis/people.service');
    await people.createStudent({ tenantId: rootA._id, actorId: teacher.user._id }, { firstName: 'Early', classLevel: '8', section: 'A', userId: early.user._id }, { classYear: NEXT });
    expect(await coursesOf(early.user._id)).toEqual({ 'Next year': 'active' });

    const s = await add('Back', { userId: back.user._id });
    await office.patch(`/api/sis/students/${s._id}`).send({ status: 'withdrawn' });
    expect(await coursesOf(back.user._id)).toEqual({ 'This year': 'withdrawn' });
    await office.patch(`/api/sis/students/${s._id}`).send({ status: 'enrolled' });
    expect(await coursesOf(back.user._id)).toEqual({ 'This year': 'active' });
  });

  it('marks courses completed for a student who passes out', async () => {
    const a = await makeUser('asha', 'student');
    const twelve = await cls(YEAR, '12', 'A');
    await link(twelve, 'Maths', await course('M12'));
    const s = await add('Asha', { classLevel: '12', userId: a.user._id });
    await office.post(`/api/sis/year-end/classes/${twelve._id}`).send({ moves: [{ studentId: s._id, to: 'out' }] });
    expect(await coursesOf(a.user._id)).toEqual({ M12: 'completed' });
  });
});

describe('Approved course choices', () => {
  async function choice(names = ['asha', 'bilal'], { max = null } = {}) {
    const term = await M.Term.create({ ...t(), name: 'Odd', code: 'ODD', status: 'active' });
    const [phy, eng] = await M.Offering.create([{ ...t(), courseCode: 'PHY101', title: 'Physics' }, { ...t(), courseCode: 'ENG101', title: 'English' }]);
    const section = async (offering, sectionNumber, lms, maxEnrollment = null) => M.Section.create({ ...t(), offeringId: offering._id, academicTermId: term._id, sectionNumber, lmsCourseId: lms?._id || null, maxEnrollment });
    const people = [];
    for (const name of names) {
      const { user } = await makeUser(name, 'student');
      const student = await M.Student.create({ ...t(), admissionNumber: `CE-${(n += 1)}`, firstName: name, userId: user._id, college: { semester: 1 } });
      await office.post(`/api/sis/college/students/${student._id}/terms/${term._id}/registration`).send({ add: ['PHY101', 'ENG101'] });
      people.push({ user, student, reg: await M.Reg.findOne({ studentId: student._id }).lean() });
    }
    const p1 = await course('Physics 1');
    const p2 = await course('Physics 2');
    await section(phy, '001', p1, max);
    await section(phy, '002', p2, max);
    return { term, phy, eng, section, people, p1, p2 };
  }
  const approve = (p) => office.post(`/api/sis/college/registrations/${p.reg._id}/approve`);
  const rows = async (term) => (await office.get(`/api/sis/college/terms/${term._id}/registrations`)).body.data.rows;

  it('enrolls on approval, spreads students over sections, and lists what is still missing', async () => {
    const { term, eng, section, people, p1, p2 } = await choice();
    for (const p of people) expect((await approve(p)).status).toBe(200);
    expect([(await roster(p1)).length, (await roster(p2)).length]).toEqual([1, 1]);
    expect((await rows(term))[0].notEnrolled).toEqual([{ courseCode: 'ENG101', reason: 'no_section' }]);
    // Once the term is over, nobody is waiting any more.
    await term.updateOne({ $set: { status: 'closed' } });
    expect((await rows(term))[0].notEnrolled).toEqual([]);
    await term.updateOne({ $set: { status: 'active' } });

    // Linking a course to the section enrolls everyone who was waiting for it.
    const e = await section(eng, '001', null);
    const made = await office.post(`/api/registrar/sections/${e._id}/link-course`).send({ create: true });
    expect(made.status).toBeLessThan(300);
    expect((await rows(term)).map((r) => r.notEnrolled)).toEqual([[], []]);
    expect(await coursesOf(people[0].user._id)).toMatchObject({ English: 'active' });
  });

  it('never goes past a section’s size, and follows the Office’s later changes', async () => {
    const { term, people, p1, p2 } = await choice(['asha', 'bilal', 'chitra'], { max: 1 });
    await Promise.all(people.map(approve));
    expect([(await roster(p1)).length, (await roster(p2)).length]).toEqual([1, 1]);
    const gaps = (await rows(term)).filter((r) => r.notEnrolled.some((g) => g.reason === 'full'));
    expect(gaps).toHaveLength(1);

    const inPhysics = people.find((p) => String(p.student._id) !== String(gaps[0].student._id));
    await office.post(`/api/sis/college/students/${inPhysics.student._id}/terms/${term._id}/registration`).send({ drop: ['PHY101'] });
    expect(Object.values(await coursesOf(inPhysics.user._id))).toEqual(['dropped']);
    await office.post(`/api/sis/college/registrations/${gaps[0]._id}/enroll`);
    expect((await rows(term)).flatMap((r) => r.notEnrolled).filter((g) => g.courseCode === 'PHY101')).toEqual([]);
  });

  it('does not enroll before approval', async () => {
    const { people } = await choice(['asha']);
    expect(await coursesOf(people[0].user._id)).toEqual({});
  });
});
