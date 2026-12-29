/** School and university rules for the catalog, and the Office screen that controls them. */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { setInstitutionMode } = require('../../../services/tenancy/institutionMode.service');

const DOMAIN = /catalog-settings\.example\.com/i;
const DAY = 24 * 60 * 60 * 1000;

describe('Catalog settings', () => {
  let app;
  let root;
  let users;
  let User;
  let Course;
  let StudentRecord;
  let SystemSettings;

  const call = (method, path, who, body) => {
    const r = request(app)[method](path).set('Host', 'localhost').query({ account: root.code });
    if (who) r.set('Authorization', `Bearer ${users[who].getSignedJwtToken()}`);
    return body ? r.send(body) : r;
  };
  const mkCourse = (code, catalog = {}, fields = {}) =>
    Course.create({
      title: `Catalog Settings ${code}`,
      description: 'A course for testing',
      instructor: users.teacher._id,
      published: true,
      rootAccountId: root._id,
      accountId: root._id,
      ...fields,
      catalog: {
        courseCode: code,
        subject: 'Science',
        isPublic: true,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 90 * DAY),
        ...catalog,
      },
    });
  const place = (who, classLevel) =>
    StudentRecord.collection.insertOne({
      rootAccountId: root._id,
      userId: users[who]._id,
      admissionNumber: `CS-${who}`,
      firstName: who,
      status: 'enrolled',
      classLevel,
      section: 'A',
    });
  const browse = async (who) =>
    Object.fromEntries(
      (await call('get', '/api/courses/available/browse', who)).body.data
        .filter((c) => /^CS/.test(c.catalog.courseCode))
        .map((c) => [c.catalog.courseCode, c])
    );
  const enroll = (who, course) => call('post', `/api/courses/${course._id}/enroll`, who, {});
  const save = (who, body) => call('patch', '/api/registrar/catalog/settings', who, body);
  const stored = (course) => Course.collection.findOne({ _id: course._id });

  const clean = async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /^Catalog Settings/ });
    await StudentRecord.collection.deleteMany({ admissionNumber: /^CS-/ });
    if (root) {
      await setInstitutionMode(root._id, 'mixed');
      await SystemSettings.collection.updateOne({ rootAccountId: root._id }, { $unset: { 'academic.catalog': 1 } });
    }
  };

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    StudentRecord = require('../../../models/sis/studentRecord.model');
    SystemSettings = require('../../../models/systemSettings.model');
  });
  beforeEach(async () => {
    clearTenantCache();
    root = await ensureDefaultRootAccount();
    await clean();
    users = {};
    for (const [key, role] of [['admin', 'admin'], ['office', 'registrar'], ['teacher', 'teacher'], ['ana', 'student'], ['ben', 'student'], ['cara', 'student']]) {
      users[key] = await User.create({ firstName: key, lastName: 'T', password: 'Password1!', email: `${key}@catalog-settings.example.com`, role, rootAccountId: root._id, accountId: root._id });
    }
  });
  afterAll(clean);

  it('starts from the institution type: schools approve and match classes, colleges enroll directly', async () => {
    const options = async (mode) => {
      await setInstitutionMode(root._id, mode);
      return (await call('get', '/api/catalog/options', 'teacher')).body.data;
    };
    expect(await options('school')).toMatchObject({ joining: 'approval', ownClassOnly: true });
    const college = await options('college');
    expect(college).toMatchObject({ joining: 'direct', ownClassOnly: false });
    expect(college.levels).toContain('Undergraduate');
    expect(await options('mixed')).toMatchObject({ joining: 'direct', ownClassOnly: false });
  });

  it('in a school, students ask to join and the teacher gets the request', async () => {
    await setInstitutionMode(root._id, 'school');
    const course = await mkCourse('CSCLUB');
    expect((await browse('ana')).CSCLUB).toMatchObject({ joinBlock: null, needsApproval: true });
    const res = await enroll('ana', course);
    expect(res.body.awaitingTeacherApproval).toBe(true);
    expect((await stored(course)).students).toEqual([]);
  });

  it('shows a school student only courses for their own class', async () => {
    await setInstitutionMode(root._id, 'school');
    await place('ana', '8');
    await place('ben', '10');
    const eight = await mkCourse('CSEIGHT', { levels: ['8'] });
    await mkCourse('CSALL');
    expect(Object.keys(await browse('ana')).sort()).toEqual(['CSALL', 'CSEIGHT']);
    expect(Object.keys(await browse('ben'))).toEqual(['CSALL']);
    expect((await enroll('ben', eight)).body).toMatchObject({ joinState: 'other_class', message: 'This course is for Class 8' });
    // Not placed in a class yet: the course shows, with what to do about it.
    expect((await browse('cara')).CSEIGHT.joinBlock.state).toBe('class_not_set');
    expect((await enroll('cara', eight)).status).toBe(403);
    // Someone already in the course keeps seeing it.
    await Course.updateOne({ _id: eight._id }, { $push: { students: users.ben._id } });
    expect((await browse('ben')).CSEIGHT.isEnrolled).toBe(true);
    // The Office can switch the rule off.
    expect((await save('office', { ownClassOnly: false })).body.data.ownClassOnly).toBe(false);
    expect((await browse('cara')).CSEIGHT.joinBlock).toBeNull();
  });

  it('never matches a college level against a class', async () => {
    await save('admin', { ownClassOnly: true });
    await place('ana', '8');
    await mkCourse('CSUG', { levels: ['Undergraduate'] });
    expect((await browse('ana')).CSUG.joinBlock).toBeNull();
  });

  it('lets the Office change joining for everyone and for one course', async () => {
    const course = await mkCourse('CSONE');
    const other = await mkCourse('CSTWO');
    expect((await save('office', { joining: 'office' })).status).toBe(200);
    expect((await enroll('ana', course)).body.joinState).toBe('enrollment_method_blocked');
    const patched = await call('patch', `/api/registrar/catalog/courses/${course._id}`, 'office', { joining: 'direct' });
    expect(patched.body.data).toMatchObject({ joining: 'direct', joiningNow: 'direct' });
    expect((await enroll('ana', course)).status).toBe(200);
    expect((await enroll('ana', other)).status).toBe(403);
    // A join code is the teacher's own invitation and still works.
    const { enrollmentQrToken } = await stored(other);
    expect((await call('post', '/api/courses/enroll-by-qr', 'ana', { token: enrollmentQrToken })).body.awaitingTeacherApproval).toBe(true);
  });

  it('keeps the rules out of teachers and students hands', async () => {
    const course = await mkCourse('CSRULE', { joining: 'office' });
    for (const who of ['teacher', 'ana']) {
      expect((await save(who, { joining: 'direct' })).status).toBe(403);
      expect((await call('get', '/api/registrar/catalog/courses', who)).status).toBe(403);
      expect((await call('patch', `/api/registrar/catalog/courses/${course._id}`, who, { isPublic: false })).status).toBe(403);
    }
    await call('put', `/api/courses/${course._id}`, 'teacher', { catalog: { joining: 'direct', subject: 'Science' } });
    expect((await stored(course)).catalog.joining).toBe('office');
    const made = await call('post', '/api/courses', 'teacher', { title: 'Catalog Settings CSNEW', description: 'A brand new course', catalog: { joining: 'direct' } });
    expect(made.status).toBe(201);
    expect(made.body.data.catalog.joining).toBeUndefined();
  });

  it('tells the Office what is hidden and why', async () => {
    await mkCourse('CSOK');
    await mkCourse('CSDRAFT', { isPublic: false, startDate: null }, { published: false });
    await mkCourse('CSENDED', { endDate: new Date(Date.now() - 5 * DAY) });
    await mkCourse('CSARCH', {}, { operationalStatus: 'archived' });
    const rows = (await call('get', '/api/registrar/catalog/courses', 'office')).body.data;
    const byCode = Object.fromEntries(rows.map((r) => [r.courseCode, r]));
    expect(byCode.CSOK).toMatchObject({ hidden: [], closed: null, instructor: 'teacher T' });
    expect(byCode.CSDRAFT.hidden).toEqual(['setting_off', 'not_published', 'no_dates']);
    expect(byCode.CSENDED).toMatchObject({ hidden: [], closed: 'ended' });
    expect(byCode.CSARCH).toBeUndefined();
  });

  it('keeps subjects to the list, in one spelling', async () => {
    const old = await mkCourse('CSMATHS', { subject: 'maths ' });
    await mkCourse('CSMATHS2', { subject: 'Maths' });
    expect((await save('office', { subjects: ['Science', ' Mathematics', 'mathematics', ''] })).body.data.subjects).toEqual(['Mathematics', 'Science']);
    const put = (subject) => call('put', `/api/courses/${old._id}`, 'teacher', { catalog: { subject } });
    expect((await put('mathematics')).body.data.catalog.subject).toBe('Mathematics');
    const refused = await put('Numbers');
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/not on your subject list/);
    await Course.updateOne({ _id: old._id }, { $set: { 'catalog.subject': 'maths' } });
    // A course that already has an unlisted subject can still be saved.
    expect((await put('maths')).status).toBe(200);
    const moved = await call('post', '/api/registrar/catalog/subjects/move', 'office', { from: 'maths', to: 'Mathematics' });
    expect(moved.body.data.moved).toBe(2);
    expect((await stored(old)).catalog.subject).toBe('Mathematics');
  });

  it('keeps the syllabus and office hours when the course form is saved', async () => {
    const course = await mkCourse('CSKEEP', { syllabusContent: '<p>Week 1</p>', officeHours: 'Mon 3pm', maxStudents: 5 });
    const res = await call('put', `/api/courses/${course._id}`, 'teacher', { catalog: { subject: 'Science', maxStudents: null } });
    expect(res.status).toBe(200);
    expect((await stored(course)).catalog).toMatchObject({ syllabusContent: '<p>Week 1</p>', officeHours: 'Mon 3pm', maxStudents: null, courseCode: 'CSKEEP' });
  });

  it('sends the term, department, course type and times a student filters by', async () => {
    const [Account, AcademicTerm, CourseOffering, CourseSection] = ['account', 'academicTerm', 'courseOffering', 'courseSection'].map((m) => require(`../../../models/${m}.model`));
    const own = { rootAccountId: root._id, accountId: root._id };
    const dept = await Account.create({ name: 'Life Sciences', code: 'CSDEPT', parentAccountId: root._id, rootAccountId: root._id });
    const term = await AcademicTerm.create({ ...own, name: 'Term CS', code: 'CSTERM', status: 'active' });
    const offering = await CourseOffering.create({ ...own, courseCode: 'CSTYPE', title: 'Typed', category: 'major' });
    const section = await CourseSection.create({ ...own, offeringId: offering._id, academicTermId: term._id, sectionNumber: '1', meetingPattern: 'Mon 10:00' });
    try {
      await mkCourse('CSTYPED', {}, { accountId: dept._id, academicTermId: term._id, offeringId: offering._id, sectionId: section._id });
      await mkCourse('CSPLAIN');
      const rows = await browse('ana');
      expect(rows.CSTYPED).toMatchObject({ department: 'Life Sciences', term: 'Term CS', courseType: 'major', times: 'Mon 10:00' });
      expect(rows.CSPLAIN).toMatchObject({ department: '', term: '', courseType: '', times: '' });
    } finally {
      for (const doc of [dept, term, offering, section]) await doc.deleteOne();
    }
  });
});
