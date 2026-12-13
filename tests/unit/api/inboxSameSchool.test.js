/**
 * Access-audit gap 7: inbox conversations never include people from another
 * school, whether or not MESSAGING_POLICY_ENFORCED is on.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /inbox-same-school\.example\.com/i;
const HOST_B = 'inbox-same-school-b.test';

describe('Inbox stays inside one school', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Conversation;
  let rootA;
  let rootB;
  let users;
  let tokens;
  let courseA;
  const prevPolicy = process.env.MESSAGING_POLICY_ENFORCED;

  const mkUser = (key, fields) =>
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@inbox-same-school.example.com`, ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Conversation = require('../../../models/Conversation');
  });

  beforeEach(async () => {
    clearTenantCache();
    await Conversation.collection.deleteMany({ subject: /^ISS / });
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Inbox Same School/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'ISSB' });
    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'ISS School B', code: 'ISSB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });
    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      teacherA: await mkUser('teacher-a', { role: 'teacher', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      teacherB: await mkUser('teacher-b', { role: 'teacher', ...inB }),
      studentB: await mkUser('student-b', { role: 'student', ...inB }),
      adminB: await mkUser('admin-b', { role: 'admin', ...inB }),
    };
    courseA = await Course.create({
      title: 'Inbox Same School A',
      description: 'A',
      instructor: users.teacherA._id,
      students: [users.studentA._id],
      published: true,
      ...inA,
    });
    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(() => {
    if (prevPolicy === undefined) delete process.env.MESSAGING_POLICY_ENFORCED;
    else process.env.MESSAGING_POLICY_ENFORCED = prevPolicy;
  });

  afterAll(async () => {
    await Conversation.collection.deleteMany({ subject: /^ISS / });
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Inbox Same School/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'ISSB' });
  });

  const compose = (key, participants, extra = {}) => {
    const r = request(app).post('/api/inbox/conversations');
    const scoped = /B$/.test(key) ? r.set('Host', HOST_B) : r.set('Host', 'localhost').query({ account: rootA.code });
    return scoped
      .set('Authorization', `Bearer ${tokens[key]}`)
      .send({ subject: `ISS ${key}`, body: '<p>hello</p>', participantIds: participants.map((p) => String(users[p]._id)), ...extra });
  };
  const count = (key) => Conversation.collection.countDocuments({ subject: `ISS ${key}` });

  describe.each(['false', 'true'])('MESSAGING_POLICY_ENFORCED=%s', (enforced) => {
    beforeEach(() => {
      process.env.MESSAGING_POLICY_ENFORCED = enforced;
    });

    it.each(['teacherB', 'studentB', 'adminB'])("%s cannot message School A's people", async (key) => {
      const res = await compose(key, ['teacherA']);
      expect(res.status).toBe(403);
      expect(await count(key)).toBe(0);
    });

    it('a mixed list with one person from another school is refused as a whole', async () => {
      const res = await compose('teacherA', ['studentA', 'studentB'], { course: String(courseA._id) });
      expect(res.status).toBe(403);
      expect(await count('teacherA')).toBe(0);
    });

    it("another school's course id cannot be used as the context", async () => {
      const res = await compose('teacherB', ['studentB'], { course: String(courseA._id) });
      expect([403, 404]).toContain(res.status);
      expect(await count('teacherB')).toBe(0);
    });

    it('messages inside one school still work', async () => {
      const res = await compose('teacherA', ['studentA'], { course: String(courseA._id) });
      expect(res.status).toBe(201);
      expect(await count('teacherA')).toBe(1);
    });
  });
});
