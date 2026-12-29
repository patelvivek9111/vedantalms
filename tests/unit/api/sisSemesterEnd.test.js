// College students: programme and semester on the record, at admission and in bulk, and the
// end-of-term screen that moves them to the next semester from their results.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { setInstitutionMode } = require('../../../services/tenancy/institutionMode.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@semesterend.example.com';
const day = 86400000;

let app;
let User;
let M;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), put: wrap('put'), patch: wrap('patch') };
};

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

const wipe = () => Promise.all([User.deleteMany({ email: /@semesterend\.example\.com$/i }), ...Object.values(M).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  M = {
    Program: require('../../../models/program.model'),
    Term: require('../../../models/academicTerm.model'),
    Offering: require('../../../models/courseOffering.model'),
    Student: require('../../../models/sis/studentRecord.model'),
    Structure: require('../../../models/sis/programStructure.model'),
    Reg: require('../../../models/sis/courseRegistration.model'),
    Result: require('../../../models/sis/courseResult.model'),
    Move: require('../../../models/sis/semesterMove.model'),
    Cert: require('../../../models/sis/certificate.model'),
    Exam: require('../../../models/sis/uniExam.model'),
    Section: require('../../../models/courseSection.model'),
    Form: require('../../../models/sis/examForm.model'),
    Cycle: require('../../../models/sis/admissionCycle.model'),
    Application: require('../../../models/sis/admissionApplication.model'),
  };
  await Promise.all(Object.values(M).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await wipe();
  rootA = await ensureDefaultRootAccount();
  await setInstitutionMode(rootA._id, 'college');
  u.office = await makeUser('office', 'registrar');
  u.stu = await makeUser('stu', 'student');
});

afterEach(async () => {
  if (mongoose.connection.readyState !== 1) return;
  await wipe();
  await setInstitutionMode(rootA._id, 'mixed');
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });
const examId = new mongoose.Types.ObjectId();

async function setup() {
  const o = as(u.office.token);
  const program = await M.Program.create({ ...t(), code: 'BSC', name: 'BSc Physics', level: 'ug', durationTerms: 2, requiredCredits: 8 });
  const term = await M.Term.create({ ...t(), name: 'Odd 2026', code: 'ODD26', startDate: new Date(Date.now() - 150 * day), endDate: new Date(Date.now() - 5 * day) });
  const next = await M.Term.create({ ...t(), name: 'Even 2027', code: 'EVEN27', startDate: new Date(Date.now() - 1 * day), endDate: new Date(Date.now() + 120 * day) });
  const student = (firstName, semester = 1, extra = {}) => M.Student.create({ ...t(), firstName, admissionNumber: `U-${firstName}`, programId: program._id, college: { semester }, ...extra });
  /** What a student took this term: { PHY101: true (passed), MAT101: false (failed), ENG101: null (no result) }. */
  const took = async (s, courses, { semester = 1, termId = term._id } = {}) => {
    await M.Reg.create({ ...t(), studentId: s._id, termId, programId: program._id, semester, status: 'approved', courses: Object.keys(courses).map((courseCode) => ({ courseCode, credits: 4 })) });
    for (const [courseCode, passed] of Object.entries(courses)) {
      if (passed !== null) await M.Result.create({ ...t(), studentId: s._id, examId, termId, semester, courseCode, credits: 4, category: 'major', passed, gradePoint: passed ? 8 : 0, grade: passed ? 'A' : 'F', published: true });
    }
  };
  const path = (semester = 1, termId = term._id) => `/api/sis/college/semester-end/${termId}/${program._id}/${semester}`;
  return { o, program, term, next, student, took, path };
}

describe('Programme and semester on a student', () => {
  it('saves them on the record, and refuses another institution’s programme or a semester that is not there', async () => {
    const { o, program, student } = await setup();
    const s = await student('Asha', 0, { programId: null });
    const url = `/api/sis/students/${s._id}`;
    const saved = (await o.patch(url).send({ programId: String(program._id), college: { semester: 2, batch: '2026', universityEnrollmentNumber: 'E1' } })).body.data;
    expect(saved).toMatchObject({ programId: String(program._id), college: { semester: 2, batch: '2026', universityEnrollmentNumber: 'E1' } });
    expect((await o.patch(url).send({ college: { semester: 3 } })).body.message).toMatch(/BSC has 2 semesters/);
    const foreign = await M.Program.create({ rootAccountId: new mongoose.Types.ObjectId(), code: 'FX', name: 'Foreign' });
    expect((await o.patch(url).send({ programId: String(foreign._id) })).status).toBe(400);
    expect((await o.patch(url).send({ programId: '', college: { semester: 0 } })).body.data.programId).toBeNull();
    // Editing something else on the record is not affected.
    expect((await o.patch(url).send({ firstName: 'Asha B' })).status).toBe(200);
  });

  it('puts a newly admitted student in the programme they applied to', async () => {
    const { o, program } = await setup();
    const cycle = (await o.post('/api/sis/admissions/cycles').send({ name: '2026-27', academicYear: '2026-27', seats: [{ classLevel: 'BSC', quota: 'general', capacity: 5 }], requiredDocuments: [] })).body.data;
    const a = (await o.post('/api/sis/admissions/applications').send({ cycleId: cycle._id, classLevel: 'BSC', source: 'walk_in', applicant: { firstName: 'Nikhil', dateOfBirth: '2008-05-01' }, guardian: { name: 'Ravi', phone: '9876500011' } })).body.data;
    const r = await o.post(`/api/sis/admissions/applications/${a._id}/enroll`).send({});
    expect(r.body.data.student).toMatchObject({ programId: String(program._id), college: { semester: 1, batch: '2026' } });
  });

  it('lists students with no place and places many at once', async () => {
    const { o, program, student } = await setup();
    const a = await student('Asha', 0, { programId: null });
    const b = await student('Bilal', 0);
    await student('Chitra', 1);
    let view = (await o.get('/api/sis/college/semester-end')).body.data;
    expect(view.unplaced.map((s) => s.name)).toEqual(['Asha', 'Bilal']);
    expect((await o.post('/api/sis/college/placements').send({ studentIds: [a._id, b._id], programId: program._id, semester: 9 })).status).toBe(400);
    expect((await o.post('/api/sis/college/placements').send({ studentIds: [a._id, b._id], programId: program._id, semester: 1, batch: '2026' })).body.data.placed).toBe(2);
    view = (await o.get('/api/sis/college/semester-end')).body.data;
    expect(view.unplacedCount).toBe(0);
    expect(view.groups).toEqual([expect.objectContaining({ code: 'BSC', semester: 1, waiting: 3, decided: 0, last: false })]);
    expect((await as(u.stu.token).get('/api/sis/college/semester-end')).status).toBe(403);
    expect((await as(u.stu.token).post('/api/sis/college/placements').send({ studentIds: [a._id], programId: program._id, semester: 1 })).status).toBe(403);
  });
});

describe('Semester end', () => {
  it('suggests from results, moves, keeps back, and undoes', async () => {
    const { o, program, term, next, student, took, path } = await setup();
    await o.put(`/api/sis/college/programs/${program._id}/structure`).send({ maxBacklogsToMoveUp: 1 });
    expect((await M.Structure.findOne({ programId: program._id }).lean()).semesters).toBe(2);
    const [asha, bilal, chitra, dev, esha] = [await student('Asha'), await student('Bilal'), await student('Chitra'), await student('Dev'), await student('Esha')];
    await student('Farid', 1, { admissionDate: new Date() }); // joined after this term
    await took(asha, { PHY101: true, MAT101: true });
    await took(bilal, { PHY101: true, MAT101: false });
    await took(chitra, { PHY101: false, MAT101: false });
    await took(dev, { PHY101: true, MAT101: null });

    // The term with results is the one offered, not the one that has just started.
    expect((await o.get('/api/sis/college/semester-end')).body.data.term.name).toBe('Odd 2026');
    const g = (await o.get(path())).body.data;
    expect(g.waiting.map((r) => [r.student.firstName, r.suggested])).toEqual([['Asha', 'up'], ['Bilal', 'up'], ['Chitra', 'stay'], ['Dev', ''], ['Esha', '']]);
    expect(g.waiting[1]).toMatchObject({ backlogs: ['MAT101'], notes: ['Still to pass: MAT101'], blockers: [], sgpa: 4 });
    expect(g.waiting[2].blockers[0]).toMatch(/2 failed courses, and the programme allows 1/);
    expect(g.waiting[3].blockers[0]).toMatch(/No published result yet for MAT101/);

    // Going past a rule needs a reason, and nobody moves until every row is fine.
    const moves = [asha, bilal, chitra].map((s) => ({ studentId: s._id, to: 'up' }));
    expect((await o.post(path()).send({ moves })).body.code).toBe('REASON_REQUIRED');
    expect(await M.Move.countDocuments({})).toBe(0);
    expect((await o.post(path()).send({ moves: [{ studentId: asha._id, to: 'finish' }] })).status).toBe(400);
    expect((await o.post(path()).send({ moves: [moves[0], moves[1], { studentId: chitra._id, to: 'stay' }] })).body.data.moved).toBe(3);
    const sem = async (s) => (await M.Student.findById(s._id).lean()).college.semester;
    expect([await sem(asha), await sem(bilal), await sem(chitra), await sem(dev), await sem(esha)]).toEqual([2, 2, 1, 1, 1]);
    expect((await o.post(path()).send({ moves: [moves[0]] })).body.code).toBe('CONFLICT');

    // The same term does not offer anyone twice, in either semester.
    expect((await o.get('/api/sis/college/semester-end')).body.data.groups).toEqual([expect.objectContaining({ semester: 1, waiting: 2, decided: 3 })]);
    expect((await o.post(path()).send({ moves: [{ studentId: dev._id, to: 'up' }], reason: 'Dean allowed' })).body.data.moved).toBe(1);
    expect((await M.Move.findOne({ studentId: dev._id }).lean()).reason).toBe('Dean allowed');

    const undoUrl = (s) => `/api/sis/college/semester-end/${term._id}/students/${s._id}/undo`;
    expect((await o.post(undoUrl(asha))).body.data.undone).toBe(true);
    expect(await sem(asha)).toBe(1);
    await M.Reg.create({ ...t(), studentId: bilal._id, termId: next._id, semester: 2, courses: [{ courseCode: 'PHY201', credits: 4 }] });
    expect((await o.post(undoUrl(bilal))).body.code).toBe('COURSES_CHOSEN');
    expect(await sem(bilal)).toBe(2);
  });

  it('completes the programme only from the last semester, once the credits are earned', async () => {
    const { o, term, student, took, path } = await setup();
    const asha = await student('Asha', 2);
    const bilal = await student('Bilal', 2);
    await took(asha, { PHY201: true, MAT201: true }, { semester: 2 });
    await took(bilal, { PHY201: true, MAT201: false }, { semester: 2 });
    const g = (await o.get(path(2))).body.data;
    expect(g.last).toBe(true);
    expect(g.waiting.map((r) => r.suggested)).toEqual(['finish', 'stay']);
    expect(g.waiting[1].blockers).toEqual(['Not passed yet: MAT201', '4 of 8 credits earned']);
    expect((await o.post(path(2)).send({ moves: [{ studentId: asha._id, to: 'up' }] })).status).toBe(400);
    await o.post(path(2)).send({ moves: [{ studentId: asha._id, to: 'finish' }, { studentId: bilal._id, to: 'stay' }] });
    expect(await M.Student.findById(asha._id).lean()).toMatchObject({ status: 'alumni', college: { semester: 2 } });
    const cert = (await o.post(`/api/sis/students/${asha._id}/leaving/preview`).send({ kind: 'alumni', reason: 'Completed' })).body.data;
    expect(cert.data).toMatchObject({ programme: 'BSc Physics', semester: 2, subjects: ['MAT201', 'PHY201'], lastResult: 'Passed, CGPA 8', qualifiedForPromotion: 'Completed the programme' });
    const undoUrl = `/api/sis/college/semester-end/${term._id}/students/${asha._id}/undo`;
    const tc = await M.Cert.collection.insertOne({ rootAccountId: rootA._id, studentId: asha._id, type: 'tc', status: 'issued' });
    expect((await o.post(undoUrl)).body.code).toBe('TC_EXISTS');
    await M.Cert.collection.deleteOne({ _id: tc.insertedId });
    expect((await o.post(undoUrl)).status).toBe(200);
    expect(await M.Student.findById(asha._id).lean()).toMatchObject({ status: 'enrolled', leftDate: null });
  });

  it('leaves a later term’s decision alone when an older term is opened', async () => {
    const { o, next, student, took, path } = await setup();
    const asha = await student('Asha');
    await took(asha, { PHY101: true }, { termId: next._id });
    await o.post(path(1, next._id)).send({ moves: [{ studentId: asha._id, to: 'up' }] });
    expect((await o.get(path(2))).body.data.waiting).toEqual([]);
  });

  it('keeps a re-exam in the semester the course was first taken', async () => {
    const { term, next, student, took } = await setup();
    const offering = await M.Offering.create({ ...t(), courseCode: 'MAT101', title: 'Maths', credits: 4, category: 'major', semester: 1, internalMax: 30, externalMax: 70 });
    const asha = await student('Asha', 2);
    await took(asha, { MAT101: false });
    const exam = await M.Exam.create({ ...t(), name: 'Re-exam', kind: 'supplementary', termId: next._id, status: 'marks_open', createdBy: u.office.user._id });
    await M.Form.create({ ...t(), examId: exam._id, studentId: asha._id, semester: 2, status: 'approved', courses: [{ courseCode: 'MAT101', credits: 4, backlog: true }] });
    // The teacher who taught her the course marks it, though the re-exam is a term later. Nobody else may.
    const url = `/api/sis/college/exams/${exam._id}/marks/MAT101`;
    const [mine, other] = [await makeUser('mine', 'teacher'), await makeUser('other', 'teacher')];
    await M.Section.create({ ...t(), offeringId: offering._id, academicTermId: term._id, sectionNumber: '1', instructorId: mine.user._id });
    await M.Section.create({ ...t(), offeringId: offering._id, academicTermId: new mongoose.Types.ObjectId(), sectionNumber: '1', instructorId: other.user._id });
    const examIds = async (who) => (await as(who.token).get('/api/sis/college/my-courses')).body.data[0].examIds;
    expect([await examIds(mine), await examIds(other)]).toEqual([[String(exam._id)], []]);
    const body = { rows: [{ studentId: asha._id, internal: 25, external: 60 }] };
    expect((await as(other.token).put(url).send(body)).status).toBe(403);
    expect((await as(mine.token).put(url).send(body)).status).toBe(200);
    expect(await M.Result.findOne({ studentId: asha._id, examId: exam._id }).lean()).toMatchObject({ semester: 1, attempt: 2, passed: true });
  });
});
