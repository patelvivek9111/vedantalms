/** What the catalog lists, who may join, and what happens to seats and the waitlist. */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /catalog-rules\.example\.com/i;
const DAY = 24 * 60 * 60 * 1000;

describe('Catalog rules', () => {
  let app;
  let root;
  let User;
  let Course;
  let AcademicTerm;
  let CourseOffering;
  let CourseSection;
  let users;

  const mkCourse = (code, fields = {}, catalog = {}) =>
    Course.create({
      title: `Catalog Rules ${code}`,
      description: 'A course',
      instructor: users.teacher._id,
      published: true,
      rootAccountId: root._id,
      accountId: root._id,
      ...fields,
      catalog: {
        subject: 'Science',
        courseCode: code,
        isPublic: true,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 90 * DAY),
        ...catalog,
      },
    });
  const call = (method, path, who, body) => {
    const r = request(app)[method](path).set('Host', 'localhost').query({ account: root.code });
    if (who) r.set('Authorization', `Bearer ${users[who].getSignedJwtToken()}`);
    return body ? r.send(body) : r;
  };
  const enroll = (who, course) => call('post', `/api/courses/${course._id}/enroll`, who, {});
  const leave = (who, course) => call('post', `/api/courses/${course._id}/unenroll-self`, who, {});
  const browse = async (who) => (await call('get', '/api/courses/available/browse', who)).body.data;
  const codes = (rows) => rows.map((c) => c.catalog.courseCode).filter((code) => /^CR/.test(code)).sort();
  const stored = (course) => Course.collection.findOne({ _id: course._id });
  const roster = async (course) => (await stored(course)).students.map(String);

  const clean = async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /^Catalog Rules/ });
    await AcademicTerm.deleteMany({ code: /^CRTERM/ });
    await CourseOffering.deleteMany({ courseCode: /^CR/ });
    await CourseSection.deleteMany({ sectionNumber: /^CR/ });
  };

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    AcademicTerm = require('../../../models/academicTerm.model');
    CourseOffering = require('../../../models/courseOffering.model');
    CourseSection = require('../../../models/courseSection.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    root = await ensureDefaultRootAccount();
    await clean();
    users = {};
    for (const [key, role] of [['teacher', 'teacher'], ['otherTeacher', 'teacher'], ...['ana', 'ben', 'cara', 'dev', 'eli'].map((n) => [n, 'student'])]) {
      users[key] = await User.create({ firstName: key, lastName: 'T', password: 'Password1!', email: `${key}@catalog-rules.example.com`, role, rootAccountId: root._id, accountId: root._id });
    }
  });
  afterAll(clean);

  it('lists only published, active courses that are switched on for the catalog', async () => {
    await mkCourse('CROPEN', {}, { syllabusContent: '<p>secret plan</p>' });
    await mkCourse('CRDRAFT', { published: false });
    await mkCourse('CROLD', { operationalStatus: 'archived' });
    await mkCourse('CRPRIVATE', {}, { isPublic: false });
    expect(codes(await browse('ana'))).toEqual(['CROPEN']);
    expect(codes(await browse('otherTeacher'))).toEqual(['CROPEN']);
    const visitor = await call('get', '/api/catalog');
    expect(codes(visitor.body)).toEqual(['CROPEN']);
    expect(visitor.text).not.toContain('secret plan');
  });

  it('keeps showing a course someone is already in or waiting for', async () => {
    await mkCourse('CRIN', { students: [users.ana._id] }, { isPublic: false });
    await mkCourse('CRWAIT', { waitlist: [{ student: users.ana._id, position: 1 }] }, { isPublic: false });
    expect(codes(await browse('ana'))).toEqual(['CRIN', 'CRWAIT']);
    expect(codes(await browse('ben'))).toEqual([]);
  });

  it('refuses joining a course the catalog does not list, but a join code still works', async () => {
    for (const [code, fields, catalog] of [
      ['CRDRAFT', { published: false }],
      ['CROLD', { operationalStatus: 'archived' }],
      ['CRPRIVATE', {}, { isPublic: false }],
      ['CRENDED', {}, { endDate: new Date(Date.now() - 3 * DAY) }],
    ]) {
      const course = await mkCourse(code, fields, catalog);
      expect((await enroll('ana', course)).status).toBe(403);
      expect(await roster(course)).toEqual([]);
    }
    const course = await Course.findOne({ title: 'Catalog Rules CRPRIVATE' });
    const byCode = await call('post', '/api/courses/enroll-by-qr', 'ana', { token: course.enrollmentQrToken });
    expect(byCode.body.awaitingTeacherApproval).toBe(true);
  });

  it('shows who asked to join only to the staff of the course', async () => {
    const course = await mkCourse('CRASK', {
      students: [users.ben._id],
      enrollmentRequests: [{ student: users.ana._id, status: 'pending' }],
      waitlist: [{ student: users.cara._id, position: 1 }],
    });
    for (const path of ['enrollment-requests', 'waitlist']) {
      expect((await call('get', `/api/courses/${course._id}/${path}`, 'teacher')).status).toBe(200);
      expect((await call('get', `/api/courses/${course._id}/${path}`, 'ben')).status).toBe(403);
      expect((await call('get', `/api/courses/${course._id}/${path}`, 'otherTeacher')).status).toBe(403);
    }
    const classmate = await call('get', `/api/courses/${course._id}`, 'ben');
    expect(classmate.status).toBe(200);
    expect(classmate.text).not.toMatch(/(ana|cara)@catalog-rules/);
    expect((await call('get', `/api/courses/${course._id}`, 'teacher')).body.data.enrollmentRequests).toHaveLength(1);
  });

  it('shows emails on the People page to classmates, not to students outside the course', async () => {
    const course = await mkCourse('CRPEOPLE', { students: [users.ana._id, users.ben._id] });
    const get = (who) => call('get', `/api/courses/${course._id}`, who);
    expect((await get('ben')).body.data.students.map((s) => s.email).sort()).toEqual(['ana@catalog-rules.example.com', 'ben@catalog-rules.example.com']);
    expect((await get('dev')).text).not.toMatch(/(ana|ben)@catalog-rules/);
  });

  it('gives the last place to one student when several join together', async () => {
    const course = await mkCourse('CRONE', {}, { maxStudents: 1 });
    const results = await Promise.all(['ana', 'ben', 'cara', 'dev', 'eli'].map((who) => enroll(who, course)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const doc = await stored(course);
    expect(doc.students).toHaveLength(1);
    expect(doc.waitlist.map((w) => w.position)).toEqual([1, 2, 3, 4]);
    expect(results.filter((r) => r.body.waitlisted)).toHaveLength(4);
  });

  it("uses the office's section limit", async () => {
    const offering = await CourseOffering.create({ courseCode: 'CRSEC', title: 'S', rootAccountId: root._id, accountId: root._id });
    const term = await AcademicTerm.create({ name: 'T', code: 'CRTERM1', status: 'active', rootAccountId: root._id, accountId: root._id });
    const course = await mkCourse('CRSEC', { students: [users.ben._id], offeringId: offering._id }, { maxStudents: 50 });
    const section = await CourseSection.create({ offeringId: offering._id, academicTermId: term._id, sectionNumber: 'CR1', maxEnrollment: 1, lmsCourseId: course._id, rootAccountId: root._id, accountId: root._id });
    await Course.updateOne({ _id: course._id }, { sectionId: section._id });
    expect((await enroll('ana', course)).body.waitlisted).toBe(true);
    expect((await browse('ana')).find((c) => c.catalog.courseCode === 'CRSEC').catalog.maxStudents).toBe(1);
  });

  it('asks for prerequisites first, from the course or the office', async () => {
    const first = await mkCourse('CRBIO1');
    const second = await mkCourse('CRBIO2', {}, { prerequisites: ['crbio1'] });
    const refused = await enroll('ana', second);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ joinState: 'prerequisites_not_met', message: 'Take CRBIO1 first' });
    expect((await browse('ana')).find((c) => c.catalog.courseCode === 'CRBIO2').joinBlock).toEqual({ state: 'prerequisites_not_met', message: 'Take CRBIO1 first' });

    await enroll('ana', first);
    expect((await browse('ana')).find((c) => c.catalog.courseCode === 'CRBIO2').joinBlock).toBeNull();
    expect((await enroll('ana', second)).status).toBe(200);

    const offering = await CourseOffering.create({ courseCode: 'CROFF', title: 'O', prerequisites: [{ courseCode: 'CRBIO1', minGrade: 'B' }], rootAccountId: root._id, accountId: root._id });
    const third = await mkCourse('CROFF', { offeringId: offering._id });
    expect((await enroll('ana', third)).body.message).toBe('You need B or better in CRBIO1');
  });

  it('tells the page when a term is not open, with the date', async () => {
    const term = await AcademicTerm.create({ name: 'Summer', code: 'CRTERM2', status: 'upcoming', enrollmentOpenDate: new Date('2099-03-05'), rootAccountId: root._id, accountId: root._id });
    const course = await mkCourse('CRSUM', { academicTermId: term._id });
    const row = (await browse('ana')).find((c) => c.catalog.courseCode === 'CRSUM');
    expect(row.joinBlock).toEqual({ state: 'term_enrollment_not_open', message: 'Enrollment for Summer opens on 5 March 2099' });
    expect((await enroll('ana', course)).status).toBe(403);
  });

  it('lets a student leave the waitlist, and rejoin after a promoted place is given up', async () => {
    const course = await mkCourse('CRW', { students: [users.dev._id] }, { maxStudents: 1 });
    for (const who of ['ana', 'ben', 'cara']) await enroll(who, course);
    expect((await call('post', `/api/courses/${course._id}/leave-waitlist`, 'ana', {})).status).toBe(200);
    expect((await call('post', `/api/courses/${course._id}/leave-waitlist`, 'ana', {})).status).toBe(404);
    let doc = await stored(course);
    expect(doc.waitlist.map((w) => [String(w.student), w.position])).toEqual([[String(users.ben._id), 1], [String(users.cara._id), 2]]);

    expect((await leave('dev', course)).body.message).toMatch(/promoted/);
    expect(await roster(course)).toEqual([String(users.ben._id)]);
    await leave('ben', course);
    expect(await roster(course)).toEqual([String(users.cara._id)]);
    expect((await enroll('ben', course)).body).toMatchObject({ waitlisted: true, position: 1 });
    doc = await stored(course);
    expect(doc.enrollmentRequests.filter((r) => String(r.student) === String(users.ben._id))).toHaveLength(1);
  });

  it('does not promote anyone while the course is still over its limit', async () => {
    const course = await mkCourse('CROVER', { students: [users.ana._id, users.ben._id, users.cara._id] }, { maxStudents: 1 });
    await enroll('dev', course);
    const res = await call('post', `/api/courses/${course._id}/unenroll`, 'teacher', { studentId: String(users.ana._id) });
    expect(res.status).toBe(200);
    expect(await roster(course)).toEqual([String(users.ben._id), String(users.cara._id)]);
    expect((await stored(course)).waitlist).toHaveLength(1);
  });
});
