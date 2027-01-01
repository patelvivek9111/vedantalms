// College academics: course types, programme structure, course choice rules, exam forms,
// hall tickets, seating, marks, moderation, results, backlogs/re-exams, degree audit, ABC/NAD files.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siscollege.example.com';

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

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  M = {
    Program: require('../../../models/program.model'),
    Term: require('../../../models/academicTerm.model'),
    Offering: require('../../../models/courseOffering.model'),
    Section: require('../../../models/courseSection.model'),
    Student: require('../../../models/sis/studentRecord.model'),
    Structure: require('../../../models/sis/programStructure.model'),
    Reg: require('../../../models/sis/courseRegistration.model'),
    Result: require('../../../models/sis/courseResult.model'),
    Exam: require('../../../models/sis/uniExam.model'),
    Form: require('../../../models/sis/examForm.model'),
    Att: require('../../../models/sis/dailyAttendance.model'),
  };
  await Promise.all(Object.values(M).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@siscollege\.example\.com$/i }), ...Object.values(M).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.prof = await makeUser('prof', 'teacher');
  u.otherprof = await makeUser('otherprof', 'teacher');
  u.stu = await makeUser('stu', 'student');
  u.stu2 = await makeUser('stu2', 'student');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@siscollege\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });
const day = 86400000;

/** BSc programme, semester 1 and 2 courses, an open term, two students in semester 2. */
async function setup({ windowOpen = true } = {}) {
  const o = as(u.office.token);
  const program = await M.Program.create({ ...t(), code: 'BSC', name: 'BSc Physics', level: 'ug' });
  const term = await M.Term.create({ ...t(), name: '2026-27 Even', code: 'EVEN27', enrollmentOpenDate: new Date(Date.now() - (windowOpen ? 5 : 20) * day), enrollmentCloseDate: new Date(Date.now() + (windowOpen ? 5 : -10) * day), startDate: new Date(Date.now() - 30 * day), endDate: new Date(Date.now() + 90 * day) });
  const course = async (courseCode, credits, category, semester, extra = {}) => (await o.post('/api/sis/college/catalog').send({ courseCode, title: `${courseCode} title`, credits, category, semester, ...extra })).body.data;
  await course('PHY101', 4, 'major', 1);
  await course('PHY201', 4, 'major', 2, { prerequisites: [{ courseCode: 'PHY101', minGrade: 'B' }] });
  await course('MAT201', 4, 'minor', 2);
  await course('ECO201', 3, 'mdc', 2);
  await course('HIS201', 3, 'mdc', 2);
  await course('ENG201', 2, 'aec', 2);
  await o.put(`/api/sis/college/programs/${program._id}/structure`).send({
    framework: 'nep',
    minCreditsPerSemester: 10,
    maxCreditsPerSemester: 14,
    requirements: [{ category: 'major', minCredits: 8 }, { category: 'minor', minCredits: 4 }, { category: 'mdc', minCredits: 3 }],
    pools: [{ name: 'Multidisciplinary', semester: 2, category: 'mdc', courseCodes: ['ECO201', 'HIS201'], minPick: 1, maxPick: 1 }],
    compulsory: [{ semester: 2, courseCode: 'ENG201' }],
    exits: [{ afterSemester: 2, credits: 12, award: 'UG Certificate' }],
  });
  const s1 = await M.Student.create({ ...t(), admissionNumber: 'C-1', firstName: 'Asha', userId: u.stu.user._id, programId: program._id, college: { semester: 2, universityEnrollmentNumber: 'U001' }, ids: { apaarId: '123456789012' } });
  const s2 = await M.Student.create({ ...t(), admissionNumber: 'C-2', firstName: 'Bilal', userId: u.stu2.user._id, programId: program._id, college: { semester: 2 } });
  return { o, program, term, s1, s2 };
}

/** A published semester-1 result for PHY101. */
async function pastResult(student, grade, point, passed = true) {
  const exam = await M.Exam.create({ ...t(), name: `Old ${Math.random()}`, termId: new mongoose.Types.ObjectId(), createdBy: u.office.user._id, status: 'published' });
  return M.Result.create({ ...t(), studentId: student._id, examId: exam._id, semester: 1, courseCode: 'PHY101', title: 'PHY101 title', credits: 4, category: 'major', internal: 25, external: 50, total: 75, grade, gradePoint: point, passed, published: true });
}

describe('College academics', () => {
  it('counts hand-ins for each student, so a class on one network is not stopped', async () => {
    const codes = [];
    for (let i = 0; i < 31; i += 1) codes.push((await as(u.stu.token).post('/api/submissions').send({})).status);
    expect(codes[29]).not.toBe(429);
    expect(codes[30]).toBe(429);
    expect((await as(u.stu2.token).post('/api/submissions').send({})).status).not.toBe(429);
  });

  it('lets a student choose courses within the rules, and the office approve them', async () => {
    const { o, term, s1, s2 } = await setup();
    await pastResult(s1, 'A', 8);
    await pastResult(s2, 'P', 4);
    const me = as(u.stu.token);
    const path = `/api/sis/college/students/${s1._id}/terms/${term._id}/registration`;
    const view = (await me.get(path)).body.data;
    expect(view.window.open).toBe(true);
    expect(view.compulsory).toEqual(['ENG201']);
    expect(view.pools[0]).toMatchObject({ name: 'Multidisciplinary', picked: 0 });

    // A course that only another programme asks for is not offered here. One that no programme names is.
    const arts = await M.Program.create({ ...t(), code: 'BA', name: 'BA English', level: 'ug' });
    for (const [courseCode, title] of [['LIT201', 'Poetry'], ['YOG201', 'Yoga']]) await o.post('/api/sis/college/catalog').send({ courseCode, title, credits: 2, category: 'vac', semester: 2 });
    await o.put(`/api/sis/college/programs/${arts._id}/structure`).send({ compulsory: [{ semester: 2, courseCode: 'LIT201' }, { semester: 2, courseCode: 'ENG201' }] });
    expect((await me.get(path)).body.data.courses.map((c) => c.courseCode)).toEqual(['ECO201', 'ENG201', 'HIS201', 'MAT201', 'PHY201', 'YOG201']);

    // Students see only their own registration.
    expect((await as(u.stu2.token).get(path)).status).toBe(403);

    // Prerequisite with a minimum grade; Bilal's P is not enough.
    expect((await as(u.stu2.token).post(`/api/sis/college/students/${s2._id}/terms/${term._id}/registration`).send({ add: ['PHY201'] })).body.data.problems[0].code).toBe('PREREQ_NOT_MET');
    expect((await me.post(path).send({ add: ['PHY101'] })).body.data.problems[0].code).toBe('ALREADY_PASSED');

    let r = (await me.post(path).send({ add: ['PHY201', 'ENG201', 'ECO201'] })).body.data;
    expect(r.credits).toBe(9);
    expect((await me.post(path).send({ add: ['HIS201'] })).body.code).toBe('POOL_FULL');
    expect((await me.post(`${path}/submit`)).body.code).toBe('INCOMPLETE');
    r = (await me.post(path).send({ add: ['MAT201'] })).body.data;
    expect(r.credits).toBe(13);
    expect((await me.post(path).send({ add: ['HIS201'], drop: ['ECO201'] })).body.data.credits).toBe(13);
    expect((await me.post(`${path}/submit`)).body.data.status).toBe('submitted');

    const list = (await o.get(`/api/sis/college/terms/${term._id}/registrations`)).body.data;
    expect(list.courseCounts).toEqual(expect.arrayContaining([{ courseCode: 'PHY201', students: 1 }]));
    expect((await o.post(`/api/sis/college/registrations/${list.rows[0]._id}/approve`)).body.data.status).toBe('approved');
    expect((await me.post(path).send({ drop: ['MAT201'] })).body.code).toBe('APPROVED');

    // Office can go past a rule with a reason.
    const ov = (await o.post(`/api/sis/college/students/${s2._id}/terms/${term._id}/registration`).send({ add: ['PHY201'], override: 'HoD approved' })).body.data;
    expect(ov.registration.courses[0]).toMatchObject({ courseCode: 'PHY201', override: 'HoD approved' });
  });

  it('closes registration outside the add/drop window except for the office', async () => {
    const { o, term, s1 } = await setup({ windowOpen: false });
    const path = `/api/sis/college/students/${s1._id}/terms/${term._id}/registration`;
    expect((await as(u.stu.token).post(path).send({ add: ['ENG201'] })).body.code).toBe('WINDOW_CLOSED');
    expect((await o.post(path).send({ add: ['ENG201'] })).body.code).toBe('WINDOW_CLOSED');
    expect((await o.post(path).send({ add: ['ENG201'], override: 'Late admission' })).status).toBe(200);
  });

  it('runs an exam: forms, fee, attendance, hall tickets, seating, marks, moderation and results', async () => {
    const { o, term, s1, s2 } = await setup();
    for (const [s, codes] of [[s1, ['PHY201', 'ENG201', 'ECO201', 'MAT201']], [s2, ['ENG201', 'HIS201', 'MAT201']]]) {
      await M.Reg.create({ ...t(), studentId: s._id, termId: term._id, semester: 2, status: 'approved', courses: codes.map((c) => ({ courseCode: c, title: c, credits: c === 'ENG201' ? 2 : c.endsWith('201') && c.startsWith('E') ? 3 : 4 })) });
    }
    // Bilal has low attendance this term.
    const cg = new mongoose.Types.ObjectId();
    for (let i = 0; i < 4; i += 1) await M.Att.create({ ...t(), classGroupId: cg, academicYear: 'x', date: new Date(Date.now() - (i + 1) * day), period: -1, markedBy: u.office.user._id, entries: [{ studentId: s1._id, status: 'present' }, { studentId: s2._id, status: i === 0 ? 'present' : 'absent' }] });

    const exam = (await o.post('/api/sis/college/exams').send({
      name: 'End semester May 2027', termId: term._id, kind: 'regular', fee: 150000, feePerBacklog: 50000, minAttendance: 75,
      papers: [{ courseCode: 'ENG201', date: '2027-05-10', session: 'FN' }, { courseCode: 'MAT201', date: '2027-05-10', session: 'FN' }, { courseCode: 'PHY201', date: '2027-05-11', session: 'AN' }],
      rooms: [{ name: 'Hall A', capacity: 3, columns: 3 }, { name: 'Hall B', capacity: 3, columns: 3 }],
    })).body.data;
    const formPath = (s) => `/api/sis/college/exams/${exam._id}/students/${s._id}/form`;
    expect((await as(u.stu.token).post(formPath(s1))).body.code).toBe('FORMS_CLOSED');
    await o.post(`/api/sis/college/exams/${exam._id}/status`).send({ status: 'forms_open' });
    const prev = (await as(u.stu.token).get(formPath(s1))).body.data;
    expect(prev).toMatchObject({ fee: 150000, attendancePercent: 100, shortage: false });
    const f1 = (await as(u.stu.token).post(formPath(s1))).body.data;
    expect((await as(u.stu.token).post(formPath(s1))).body.code).toBe('FORM_EXISTS');
    const f2 = (await as(u.stu2.token).post(formPath(s2))).body.data;
    expect(f2.attendancePercent).toBe(25);

    expect((await o.post(`/api/sis/college/forms/${f1._id}/decide`).send({ status: 'approved' })).body.code).toBe('FEE_UNPAID');
    const ok = (await o.post(`/api/sis/college/forms/${f1._id}/decide`).send({ feePaid: true, feeReference: 'RCPT/1', status: 'approved' })).body.data;
    expect(ok.hallTicketNumber).toMatch(/^HT-/);
    expect((await o.post(`/api/sis/college/forms/${f2._id}/decide`).send({ feePaid: true, status: 'approved' })).body.code).toBe('ATTENDANCE_SHORT');
    expect((await o.post(`/api/sis/college/forms/${f2._id}/decide`).send({ condoned: true })).status).toBe(400);
    expect((await o.post(`/api/sis/college/forms/${f2._id}/decide`).send({ condoned: true, condoneReason: 'Medical certificate', status: 'approved' })).body.data.status).toBe('approved');

    // Seating mixes papers: neighbours write different courses.
    const plan = (await o.post(`/api/sis/college/exams/${exam._id}/seating`)).body.data;
    const may10 = plan.find((p) => p.session === 'FN');
    expect(may10.candidates).toBe(4);
    expect(may10.rooms[0].seats.map((s) => s.courseCode)).toEqual(['ENG201', 'MAT201', 'ENG201']);
    const ht = (await as(u.stu.token).get(`/api/sis/college/forms/${f1._id}/hall-ticket`)).body.data;
    expect(ht.papers.find((p) => p.courseCode === 'ENG201')).toMatchObject({ room: 'Hall A', seat: 1 });
    expect((await as(u.stu2.token).get(`/api/sis/college/forms/${f1._id}/hall-ticket`)).status).toBe(403);

    // Marks: course teacher or office only, while marks are open.
    await o.post(`/api/sis/college/exams/${exam._id}/status`).send({ status: 'forms_closed' });
    const mathOff = await M.Offering.findOne({ courseCode: 'MAT201' });
    await M.Section.create({ ...t(), offeringId: mathOff._id, academicTermId: term._id, sectionNumber: '1', instructorId: u.prof.user._id });
    const sheet = `/api/sis/college/exams/${exam._id}/marks/MAT201`;
    expect((await as(u.prof.token).put(sheet).send({ rows: [] })).body.code).toBe('MARKS_CLOSED');
    await o.post(`/api/sis/college/exams/${exam._id}/status`).send({ status: 'marks_open' });
    expect((await as(u.otherprof.token).get(sheet)).body.code).toBe('NOT_YOUR_COURSE');
    expect((await as(u.prof.token).put(sheet).send({ rows: [{ studentId: s1._id, internal: 31, external: 50 }] })).status).toBe(400);
    const saved = (await as(u.prof.token).put(sheet).send({ rows: [{ studentId: s1._id, internal: 28, external: 62 }, { studentId: s2._id, internal: 20, external: 25 }] })).body.data.rows;
    expect(saved.find((r) => r.student.firstName === 'Asha')).toMatchObject({ total: 90, grade: 'O', passed: true });
    // Bilal: 25/70 external is 35.7%, below the 40% external pass mark.
    expect(saved.find((r) => r.student.firstName === 'Bilal')).toMatchObject({ grade: 'F', passed: false });

    await o.put(`/api/sis/college/exams/${exam._id}/marks/ENG201`).send({ rows: [{ studentId: s1._id, internal: 20, external: 40 }, { studentId: s2._id, absent: true }] });
    expect((await o.post(`/api/sis/college/exams/${exam._id}/moderate`).send({ marks: 3 })).status).toBe(403);
    expect((await as(u.admin.token).post(`/api/sis/college/exams/${exam._id}/moderate`).send({ courseCode: 'MAT201', marks: 3 })).body.data.lifted).toBe(1);
    const bilalMath = await M.Result.findOne({ studentId: s2._id, courseCode: 'MAT201' }).lean();
    // 25 + 3 = 28/70 = 40% external; total 48% is a C.
    expect(bilalMath).toMatchObject({ moderation: 3, passed: true, grade: 'C', total: 48 });

    // Students see results only once published.
    expect((await as(u.stu2.token).get(`/api/sis/college/students/${s2._id}/results`)).body.data.semesters).toHaveLength(0);
    await o.post(`/api/sis/college/exams/${exam._id}/status`).send({ status: 'published' });
    const res2 = (await as(u.stu2.token).get(`/api/sis/college/students/${s2._id}/results`)).body.data;
    expect(res2.backlogs).toEqual(['ENG201']);
    expect(res2.semesters[0].rows.find((r) => r.courseCode === 'ENG201')).toMatchObject({ grade: 'Ab', passed: false });
    const res1 = (await as(u.stu.token).get(`/api/sis/college/students/${s1._id}/results`)).body.data;
    // MAT201 O (10) x4, ENG201 B+ (7: 60/100) x2 -> (40 + 14) / 6 = 9
    expect(res1.semesters[0].sgpa).toBe(9);
    expect((await o.post(`/api/sis/college/exams/${exam._id}/status`).send({ status: 'marks_open' })).status).toBe(403);

    // ABC file has a row per course with credits earned, and lists students with no APAAR ID.
    const abc = (await o.get(`/api/sis/college/exams/${exam._id}/abc`)).body.data;
    expect(abc.missingApaar).toEqual(['Bilal']);
    const eng = abc.rows.find((r) => r[0] === '123456789012' && r[5] === 'ENG201');
    expect(eng.slice(7, 11)).toEqual([2, 2, 'B+', 7]);
    expect((await o.post(`/api/sis/college/exams/${exam._id}/abc/uploaded`)).body.data.marked).toBe(4);
    const nad = (await o.get(`/api/sis/college/exams/${exam._id}/nad`)).body.data;
    expect(nad.columns.slice(0, 5)).toEqual(['ORG_NAME', 'ACADEMIC_COURSE_ID', 'COURSE_NAME', 'SESSION', 'REGN_NO']);
    expect(nad.rows.find((r) => r[4] === 'U001')[12]).toBe('PASS');
    expect(nad.uploadEnabled).toBe(false);
  });

  it('puts backlogs on the re-exam form, caps the re-exam grade and keeps the internal marks', async () => {
    const { o, program, term, s1 } = await setup();
    await M.Structure.updateOne({ programId: program._id }, { $set: { reexamGradeCap: 'A' } });
    const first = await M.Exam.create({ ...t(), name: 'Regular', termId: term._id, createdBy: u.office.user._id, status: 'published' });
    await M.Result.create({ ...t(), studentId: s1._id, examId: first._id, semester: 2, courseCode: 'MAT201', title: 'MAT201 title', credits: 4, category: 'minor', internal: 27, external: 10, total: 37, grade: 'F', gradePoint: 0, passed: false, published: true });
    const supp = (await o.post('/api/sis/college/exams').send({ name: 'Supplementary July 2027', termId: term._id, kind: 'supplementary', fee: 0, feePerBacklog: 50000 })).body.data;
    await o.post(`/api/sis/college/exams/${supp._id}/status`).send({ status: 'forms_open' });
    const prev = (await as(u.stu.token).get(`/api/sis/college/exams/${supp._id}/students/${s1._id}/form`)).body.data;
    expect(prev.courses).toEqual([{ courseCode: 'MAT201', title: 'MAT201 title', credits: 4, backlog: true }]);
    expect(prev.fee).toBe(50000);
    const f = (await as(u.stu.token).post(`/api/sis/college/exams/${supp._id}/students/${s1._id}/form`)).body.data;
    await o.post(`/api/sis/college/forms/${f._id}/decide`).send({ feePaid: true, status: 'approved' });
    // A paper failed later does not appear on a form that was already sent.
    await pastResult(s1, 'F', 0, false);
    const sent = (await as(u.stu.token).get(`/api/sis/college/exams/${supp._id}/students/${s1._id}/form`)).body.data;
    expect([sent.courses.map((c) => c.courseCode), sent.fee]).toEqual([['MAT201'], 50000]);
    await o.post(`/api/sis/college/exams/${supp._id}/status`).send({ status: 'forms_closed' });
    await o.post(`/api/sis/college/exams/${supp._id}/status`).send({ status: 'marks_open' });
    const row = (await o.put(`/api/sis/college/exams/${supp._id}/marks/MAT201`).send({ rows: [{ studentId: s1._id, external: 68 }] })).body.data.rows[0];
    // 27 + 68 = 95 would be O, capped at A on a re-exam; internal carried over.
    expect(row).toMatchObject({ internal: 27, total: 95, grade: 'A', attempt: 2, passed: true });
    const latest = await M.Result.find({ studentId: s1._id, courseCode: 'MAT201' }).sort({ attempt: 1 }).lean();
    expect(latest.map((r) => r.isLatest)).toEqual([false, true]);
  });

  it('audits the degree, with a what-if, and keeps other colleges out', async () => {
    const { o, s1 } = await setup();
    await pastResult(s1, 'A', 8);
    const audit = (await as(u.stu.token).post(`/api/sis/college/students/${s1._id}/audit`).send({})).body.data;
    expect(audit.requirements).toEqual([
      { category: 'major', required: 8, earned: 4, remaining: 4 },
      { category: 'minor', required: 4, earned: 0, remaining: 4 },
      { category: 'mdc', required: 3, earned: 0, remaining: 3 },
    ]);
    expect(audit.cgpa).toBe(8);
    expect(audit.exits[0].reached).toBe(false);
    const wi = (await as(u.stu.token).post(`/api/sis/college/students/${s1._id}/audit`).send({ whatIf: [{ courseCode: 'PHY201', grade: 'O' }, { courseCode: 'MAT201', grade: 'B' }, { courseCode: 'ECO201', grade: 'A+' }] })).body.data;
    expect(wi.complete).toBe(true);
    expect(wi.exits[0].reached).toBe(true);
    // (4*8 + 4*10 + 4*6 + 3*9) / 15 = 8.2
    expect(wi.whatIfCgpa).toBe(8.2);
    expect((await as(u.stu2.token).post(`/api/sis/college/students/${s1._id}/audit`).send({})).status).toBe(403);

    const other = new mongoose.Types.ObjectId();
    const foreign = await M.Student.create({ rootAccountId: other, accountId: other, admissionNumber: 'X', firstName: 'Foreign', college: { semester: 2 } });
    const fexam = await M.Exam.create({ rootAccountId: other, accountId: other, name: 'X', termId: new mongoose.Types.ObjectId(), createdBy: u.office.user._id });
    const fprog = await M.Program.create({ rootAccountId: other, accountId: other, code: 'FX', name: 'Foreign' });
    expect((await o.post(`/api/sis/college/students/${foreign._id}/audit`).send({})).status).toBe(404);
    expect((await o.get(`/api/sis/college/exams/${fexam._id}/forms`)).status).toBe(404);
    expect((await o.get(`/api/sis/college/programs/${fprog._id}/structure`)).status).toBe(404);
    expect((await o.get('/api/sis/college/catalog')).body.data.every((c) => c.courseCode !== 'X')).toBe(true);
    expect((await as(u.stu.token).get('/api/sis/college/exams/' + fexam._id + '/forms')).status).toBe(403);
    expect((await as(u.stu.token).get('/api/sis/college/me')).body.data).toMatchObject({ name: 'Asha', semester: 2 });
  });
});
