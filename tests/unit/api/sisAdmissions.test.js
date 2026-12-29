// SIS admissions: cycles, seat matrix, application stages and enrolment.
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
const DOMAIN = '@sisadmissions.example.com';

describe('SIS admissions API', () => {
  let app;
  let User;
  let AdmissionCycle;
  let AdmissionApplication;
  let StudentRecord;
  let Guardian;
  let GuardianLink;
  let SisCounter;
  let rootA;
  let office;

  const as = (token) => {
    const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
    return { get: wrap('get'), post: wrap('post'), patch: wrap('patch') };
  };

  async function makeUser(name, role) {
    await User.create({ firstName: name, lastName: 'Adm', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
    const user = await User.findOne({ email: `${name}${DOMAIN}` });
    const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
    await ensureAccountMembership({ user, rootAccountId: rootA._id, role: role === 'teacher' ? 'teacher' : role });
    const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
    return res.body.token;
  }

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    AdmissionCycle = require('../../../models/sis/admissionCycle.model');
    AdmissionApplication = require('../../../models/sis/admissionApplication.model');
    StudentRecord = require('../../../models/sis/studentRecord.model');
    Guardian = require('../../../models/sis/guardian.model');
    GuardianLink = require('../../../models/sis/guardianLink.model');
    SisCounter = require('../../../models/sis/sisCounter.model');
    await Promise.all([AdmissionCycle.init(), AdmissionApplication.init(), StudentRecord.init(), SisCounter.init()]);
  });

  beforeEach(async () => {
    clearTenantCache();
    await Promise.all([
      User.deleteMany({ email: /@sisadmissions\.example\.com$/i }),
      AdmissionCycle.deleteMany({}),
      AdmissionApplication.deleteMany({}),
      StudentRecord.deleteMany({}),
      Guardian.deleteMany({}),
      GuardianLink.deleteMany({}),
      SisCounter.deleteMany({}),
      require('../../../models/sis/classGroup.model').deleteMany({}),
    ]);
    rootA = await ensureDefaultRootAccount();
    office = await makeUser('office', 'registrar');
  });


  async function cycle(seats = [{ classLevel: '1', quota: 'general', capacity: 1 }, { classLevel: '1', quota: 'rte', capacity: 1 }]) {
    const res = await as(office).post('/api/sis/admissions/cycles').send({
      name: '2027-28', academicYear: '2027-28', applicationPrefix: 'APP27-', admissionNumberPrefix: '2027/', seats, requiredDocuments: ['birth_certificate'],
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  const apply = (cycleId, extra = {}) =>
    as(office).post('/api/sis/admissions/applications').send({
      cycleId, classLevel: '1', source: 'walk_in',
      applicant: { firstName: 'Asha', lastName: 'Rao', dateOfBirth: '2021-05-01', gender: 'female' },
      guardian: { name: 'Meera Rao', relationship: 'mother', phone: '9876543210' },
      ...extra,
    });

  it('takes an enquiry through to an enrolled student with a guardian', async () => {
    const c = await cycle();
    const a = await apply(c._id);
    expect(a.status).toBe(201);
    expect(a.body.data).toMatchObject({ applicationNumber: 'APP27-0001', stage: 'enquiry' });
    expect(a.body.data.documents).toEqual([expect.objectContaining({ type: 'birth_certificate', status: 'pending' })]);
    const id = a.body.data._id;

    const bad = await as(office).post(`/api/sis/admissions/applications/${id}/stage`).send({ to: 'accepted' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('BAD_TRANSITION');

    expect((await as(office).post(`/api/sis/admissions/applications/${id}/stage`).send({ to: 'applied' })).status).toBe(200);
    const docsPending = await as(office).post(`/api/sis/admissions/applications/${id}/stage`).send({ to: 'offered' });
    expect(docsPending.status).toBe(409);
    expect(docsPending.body.code).toBe('DOCUMENTS_PENDING');

    await as(office).post(`/api/sis/admissions/applications/${id}/documents`).send({ type: 'birth_certificate', status: 'verified' });
    const offered = await as(office).post(`/api/sis/admissions/applications/${id}/stage`).send({ to: 'offered', offer: { section: 'B' } });
    expect(offered.status).toBe(200);
    expect(offered.body.data.offer.section).toBe('B');
    await as(office).post(`/api/sis/admissions/applications/${id}/stage`).send({ to: 'accepted' });

    const enrolled = await as(office).post(`/api/sis/admissions/applications/${id}/enroll`).send({});
    expect(enrolled.status).toBe(201);
    expect(enrolled.body.data.student).toMatchObject({ admissionNumber: '2027/0001', classLevel: '1', section: 'B', status: 'enrolled', firstName: 'Asha' });
    const links = await GuardianLink.find({ studentId: enrolled.body.data.student._id }).lean();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ relationship: 'mother', isPrimary: true });

    const again = await as(office).post(`/api/sis/admissions/applications/${id}/enroll`).send({});
    expect(again.status).toBe(409);
    expect(await StudentRecord.countDocuments({})).toBe(1);

    const detail = await as(office).get(`/api/sis/admissions/applications/${id}`);
    expect(detail.body.data.application.stageHistory.map((h) => h.to)).toEqual(['enquiry', 'applied', 'offered', 'accepted', 'enrolled']);
    expect(String(detail.body.data.application.studentRecordId)).toBe(String(enrolled.body.data.student._id));
  });

  describe('admitting in one go', () => {
    const FeeHead = () => require('../../../models/sis/feeHead.model');
    const FeeStructure = () => require('../../../models/sis/feeStructure.model');
    const FeeDemand = () => require('../../../models/sis/feeDemand.model');
    const ClassGroup = () => require('../../../models/sis/classGroup.model');
    const StudentDocument = () => require('../../../models/sis/studentDocument.model');
    const days = (n) => new Date(Date.now() + n * 86400000);
    const admit = (id, body) => as(office).post(`/api/sis/admissions/applications/${id}/enroll`).send(body);
    const plan = async (id) => (await as(office).get(`/api/sis/admissions/applications/${id}/admit-plan`)).body.data;
    let scope;
    let structure;

    beforeEach(async () => {
      await Promise.all([FeeHead(), FeeStructure(), FeeDemand(), ClassGroup(), StudentDocument()].map((M) => M.deleteMany({})));
      scope = { rootAccountId: rootA._id, accountId: rootA._id };
      const createdBy = (await User.findOne({ email: `office${DOMAIN}` }))._id;
      await ClassGroup().create([
        { ...scope, academicYear: '2027-28', classLevel: '1', section: 'A', capacity: 1, createdBy },
        { ...scope, academicYear: '2027-28', classLevel: '1', section: 'B', createdBy },
      ]);
      await StudentRecord.create({ ...scope, admissionNumber: 'OLD-1', firstName: 'Old', classLevel: '1', section: 'A', status: 'enrolled', createdBy });
      const head = await FeeHead().create({ ...scope, name: 'Tuition', gstRate: 18, createdBy });
      const lines = [{ feeHeadId: head._id, amount: 100000 }];
      const base = { ...scope, academicYear: '2027-28', classLevels: ['1'], createdBy };
      structure = await FeeStructure().create({
        ...base, name: 'Tuition', status: 'published',
        instalments: [{ label: 'Term 1', dueDate: days(-120), lines }, { label: 'Term 2', dueDate: days(30), lines }],
      });
      await FeeStructure().create({ ...base, name: 'Not agreed yet', status: 'draft', instalments: [{ label: 'All', dueDate: days(30), lines }] });
    });

    it('sets the class, number, bills, papers and parent app with one request', async () => {
      const c = await cycle();
      const id = (await apply(c._id)).body.data._id;

      const p = await plan(id);
      expect(p).toMatchObject({ canAdmit: true, academicYear: '2027-28', admissionNumber: '2027/0001', suggestedSection: 'B', seatsLeft: 1, guardian: { alreadyHere: false, hasParentApp: false } });
      expect(p.sections.map((x) => [x.section, x.studentCount])).toEqual([['A', 1], ['B', 0]]);
      expect(p.feePlans).toHaveLength(1);
      expect(p.feePlans[0].instalments.map((i) => [i.label, i.amount, i.suggested])).toEqual([['Term 1', 118000, false], ['Term 2', 118000, true]]);
      // Looking does not use up the number.
      expect((await plan(id)).admissionNumber).toBe('2027/0001');

      const body = { section: p.suggestedSection, instalmentIds: [p.feePlans[0].instalments[1]._id], parentApp: true, guardianEmail: `meera${DOMAIN}` };
      const early = await admit(id, body);
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('DOCUMENTS_PENDING');
      expect(await StudentRecord.countDocuments({ firstName: 'Asha' })).toBe(0);

      const paper = (await AdmissionApplication.findById(id).lean()).documents[0]._id;
      const done = await admit(id, { ...body, receivedDocuments: [paper] });
      expect(done.status).toBe(201);
      const { student, steps } = done.body.data;
      expect(student).toMatchObject({ admissionNumber: '2027/0001', classLevel: '1', section: 'B', status: 'enrolled' });
      expect(steps.map((x) => [x.key, x.ok])).toEqual([['guardian', true], ['papers', true], ['fees', true], ['parentApp', true]]);
      expect(steps[2]).toMatchObject({ bills: 1, total: 118000 });
      expect(steps[3].inviteUrl).toMatch(/^http/);
      expect((await StudentDocument().find({ studentId: student._id }).lean()).map((d) => [d.type, d.status])).toEqual([['Birth certificate', 'received']]);
      expect(await Guardian.findOne({ phone: '9876543210' }).lean()).toMatchObject({ email: `meera${DOMAIN}` });

      // The left-out term stays left out when the accountant applies the plan again.
      await require('../../../services/sis/fees.service').applyStructure({ tenantId: String(rootA._id), actorId: structure.createdBy, user: { role: 'accountant' } }, structure._id);
      const bills = await FeeDemand().find({ studentId: student._id }).sort({ dueDate: 1 }).lean();
      expect(bills.map((b) => [b.label, b.status === 'cancelled'])).toEqual([['Tuition: Term 1', true], ['Tuition: Term 2', false]]);
    });

    it('refuses a class that does not exist and a parent app with no email, before creating anything', async () => {
      const c = await cycle();
      const id = (await apply(c._id)).body.data._id;
      const wrong = await admit(id, { section: 'Z', force: true });
      expect(wrong.status).toBe(400);
      expect(wrong.body.code).toBe('CLASS_REQUIRED');
      expect((await admit(id, { section: 'B', force: true, parentApp: true })).body.code).toBe('EMAIL_REQUIRED');
      expect(await StudentRecord.countDocuments({ firstName: 'Asha' })).toBe(0);
      expect((await AdmissionApplication.findById(id).lean()).stage).toBe('enquiry');
    });

    it('keeps the child admitted and says what is left when the parent app cannot be set up', async () => {
      const c = await cycle();
      const id = (await apply(c._id)).body.data._id;
      const res = await admit(id, { section: 'B', force: true, parentApp: true, guardianEmail: `office${DOMAIN}` });
      expect(res.status).toBe(201);
      expect(res.body.data.student.firstName).toBe('Asha');
      expect(res.body.data.steps.find((x) => x.key === 'parentApp')).toMatchObject({ ok: false, message: expect.stringMatching(/already belongs/) });
    });

    it('holds the seat limit for a direct admission and ticks no fees for an RTE seat', async () => {
      const c = await cycle();
      const one = (await apply(c._id)).body.data._id;
      const two = (await apply(c._id)).body.data._id;
      expect((await admit(one, { section: 'B', force: true })).status).toBe(201);
      const paper = (await AdmissionApplication.findById(two).lean()).documents[0]._id;
      expect((await admit(two, { section: 'B', receivedDocuments: [paper] })).body.code).toBe('SEATS_FULL');
      const rte = (await apply(c._id, { quota: 'rte' })).body.data._id;
      expect((await plan(rte)).feePlans[0].instalments.every((i) => !i.suggested)).toBe(true);
    });
  });

  it('holds seats per class and quota, and allows a recorded override', async () => {
    const c = await cycle();
    const ids = [];
    for (let i = 0; i < 2; i += 1) {
      const a = (await apply(c._id, { stage: 'applied' })).body.data;
      await as(office).post(`/api/sis/admissions/applications/${a._id}/documents`).send({ type: 'birth_certificate', status: 'received' });
      ids.push(a._id);
    }
    expect((await as(office).post(`/api/sis/admissions/applications/${ids[0]}/stage`).send({ to: 'offered' })).status).toBe(200);
    const full = await as(office).post(`/api/sis/admissions/applications/${ids[1]}/stage`).send({ to: 'offered' });
    expect(full.status).toBe(409);
    expect(full.body.code).toBe('SEATS_FULL');

    const rte = await apply(c._id, { stage: 'applied', quota: 'rte' });
    await as(office).post(`/api/sis/admissions/applications/${rte.body.data._id}/documents`).send({ type: 'birth_certificate', status: 'received' });
    expect((await as(office).post(`/api/sis/admissions/applications/${rte.body.data._id}/stage`).send({ to: 'offered' })).status).toBe(200);

    const forced = await as(office).post(`/api/sis/admissions/applications/${ids[1]}/stage`).send({ to: 'offered', force: true, note: 'Principal approved extra seat' });
    expect(forced.status).toBe(200);

    const seats = (await as(office).get(`/api/sis/admissions/cycles/${c._id}/seats`)).body.data.seats;
    expect(seats).toEqual([
      expect.objectContaining({ classLevel: '1', quota: 'general', capacity: 1, taken: 2, available: 0 }),
      expect.objectContaining({ classLevel: '1', quota: 'rte', capacity: 1, taken: 1, available: 0 }),
    ]);

    const funnel = (await as(office).get(`/api/sis/admissions/cycles/${c._id}/funnel`)).body.data;
    expect(funnel).toMatchObject({ total: 3, byStage: { offered: 3 }, bySource: { walk_in: 3 } });
  });

  it('lists with stage counts and search, and keeps a closed cycle closed', async () => {
    const c = await cycle();
    await apply(c._id);
    await apply(c._id, { applicant: { firstName: 'Kiran' }, guardian: { name: 'Ravi', phone: '9000000001' } });
    const list = await as(office).get(`/api/sis/admissions/applications?cycleId=${c._id}&search=9000000001`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].applicant.firstName).toBe('Kiran');
    expect(list.body.stageCounts).toEqual({ enquiry: 1 });

    const kiran = list.body.data[0];
    await as(office).patch(`/api/sis/admissions/applications/${kiran._id}`).send({ followUpAt: '2020-01-01' });
    const due = await as(office).get(`/api/sis/admissions/applications?cycleId=${c._id}&followUpDue=true`);
    expect(due.body.data.map((a) => a._id)).toEqual([kiran._id]);

    await as(office).patch(`/api/sis/admissions/cycles/${c._id}`).send({ isOpen: false });
    expect((await apply(c._id)).status).toBe(400);
  });

  it('rolls back the stage if the admission number is already taken', async () => {
    const c = await cycle([]);
    await StudentRecord.create({ admissionNumber: 'TAKEN-1', firstName: 'X', rootAccountId: rootA._id, accountId: rootA._id });
    const a = (await apply(c._id, { stage: 'applied' })).body.data;
    await as(office).post(`/api/sis/admissions/applications/${a._id}/stage`).send({ to: 'offered', force: true });
    const res = await as(office).post(`/api/sis/admissions/applications/${a._id}/enroll`).send({ admissionNumber: 'TAKEN-1' });
    expect(res.status).toBe(409);
    const after = await AdmissionApplication.findById(a._id).lean();
    expect(after.stage).toBe('offered');
    expect(after.stageHistory.map((h) => h.to)).toEqual(['applied', 'offered']);
  });

  it('turns the online form on with a fresh link, and can replace the link', async () => {
    const c = await cycle();
    expect(c.publicToken).toBeNull();
    const on = await as(office).patch(`/api/sis/admissions/cycles/${c._id}`).send({ publicFormEnabled: true });
    expect(on.body.data.publicToken).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const again = await as(office).patch(`/api/sis/admissions/cycles/${c._id}`).send({ regeneratePublicLink: true });
    expect(again.body.data.publicToken).not.toBe(on.body.data.publicToken);
  });

  it('refuses teachers and other schools', async () => {
    const teacher = await makeUser('teach', 'teacher');
    expect((await as(teacher).get('/api/sis/admissions/applications')).status).toBe(403);

    const otherRoot = new mongoose.Types.ObjectId();
    const foreignCycle = await AdmissionCycle.create({ name: 'Other', rootAccountId: otherRoot, accountId: otherRoot });
    expect((await apply(foreignCycle._id)).status).toBe(404);
    const foreignApp = await AdmissionApplication.create({
      cycleId: foreignCycle._id, applicationNumber: 'X-1', classLevel: '1', applicant: { firstName: 'F' }, rootAccountId: otherRoot, accountId: otherRoot,
    });
    expect((await as(office).get(`/api/sis/admissions/applications/${foreignApp._id}`)).status).toBe(404);
    expect((await as(office).post(`/api/sis/admissions/applications/${foreignApp._id}/stage`).send({ to: 'applied' })).status).toBe(404);
    expect((await as(office).get(`/api/sis/admissions/cycles/${foreignCycle._id}/seats`)).status).toBe(404);
  });
});

describe('SIS online admission form', () => {
  let app;
  let AdmissionCycle;
  let AdmissionApplication;
  let rootA;

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    AdmissionCycle = require('../../../models/sis/admissionCycle.model');
    AdmissionApplication = require('../../../models/sis/admissionApplication.model');
    await AdmissionCycle.init();
  });

  beforeEach(async () => {
    clearTenantCache();
    await Promise.all([AdmissionCycle.deleteMany({}), AdmissionApplication.deleteMany({})]);
    rootA = await ensureDefaultRootAccount();
  });

  const form = { classLevel: '1', applicant: { firstName: 'Asha', lastName: 'Rao' }, guardian: { name: 'Meera Rao', phone: '98765 43210' } };

  it('stays off until enabled, then files applications in the cycle’s own school', async () => {
    const otherRoot = new mongoose.Types.ObjectId();
    const cycle = await AdmissionCycle.create({ name: 'Web', rootAccountId: otherRoot, accountId: otherRoot, seats: [{ classLevel: '1', capacity: 10 }] });
    expect(cycle.publicToken).toBeNull();

    cycle.publicFormEnabled = true;
    cycle.publicToken = 'tok_abcdefghijklmnopqrstu';
    await cycle.save();

    const info = await request(app).get(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST);
    expect(info.status).toBe(200);
    expect(info.body.data).toMatchObject({ cycleName: 'Web', classes: ['1'] });

    const sent = await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send({ ...form, quota: 'rte', stage: 'enrolled' });
    expect(sent.status).toBe(201);
    expect(sent.body.data.applicationNumber).toBe('APP-0001');
    const saved = await AdmissionApplication.findOne({}).lean();
    // Filed under the cycle's school even though the request came in on another host's default school.
    expect(String(saved.rootAccountId)).toBe(String(otherRoot));
    expect(String(saved.rootAccountId)).not.toBe(String(rootA._id));
    expect(saved).toMatchObject({ stage: 'applied', source: 'website', quota: 'general' });
    expect(saved.submittedOnline.at).toBeTruthy();
  });

  it('rejects unknown or closed links, bad input, honeypot hits and floods', async () => {
    const cycle = await AdmissionCycle.create({
      name: 'Web', rootAccountId: rootA._id, accountId: rootA._id, seats: [{ classLevel: '1', capacity: 10 }], publicFormEnabled: true, publicToken: 'tok_zyxwvutsrqponmlkjihg',
    });
    expect((await request(app).get('/api/public/admissions/tok_nope_nope_nope_nope').set('Host', HOST)).status).toBe(404);

    const bad = await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send({ classLevel: '9', applicant: {}, guardian: { phone: '12' } });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/first name.*class from the list.*Parent's name.*phone/i);

    expect((await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send({ ...form, website: 'spam.example' })).status).toBe(400);

    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send(form)).status).toBe(201);
    }
    expect((await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send(form)).status).toBe(429);

    await AdmissionCycle.updateOne({ _id: cycle._id }, { isOpen: false });
    expect((await request(app).post(`/api/public/admissions/${cycle.publicToken}`).set('Host', HOST).send({ ...form, guardian: { name: 'X', phone: '9000000000' } })).status).toBe(404);
  });
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await require('../../../models/user.model').deleteMany({ email: /@sisadmissions\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});
