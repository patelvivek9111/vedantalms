/**
 * Cross-school isolation: inside a signed-in request, models that carry a
 * school id (rootAccountId) only return or change documents of the caller's
 * own school. Jobs, scripts and platform admins are not scoped.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { runWithTenant } = require('../../../utils/tenantContext');

const DOMAIN = /tenant-scope\.example\.com/i;
const HOST_B = 'tenant-scope-b.test';

describe('School-scoped queries for signed-in requests', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Module;
  let Page;
  let rootA;
  let rootB;
  let courseA;
  let courseB;
  let moduleA;
  let pageA;
  let legacyCourse;
  let users;
  let tokens;
  const previousScope = process.env.TENANT_QUERY_SCOPE;

  const mkUser = (key, fields) =>
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@tenant-scope.example.com`, ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Page = require('../../../models/page.model');
  });

  beforeEach(async () => {
    delete process.env.TENANT_QUERY_SCOPE;
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.collection.deleteMany({ title: /Tenant Scope/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'TSCOPEB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'TS School B', code: 'TSCOPEB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });

    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      teacherA: await mkUser('teacher-a', { role: 'teacher', ...inA }),
      adminA: await mkUser('admin-a', { role: 'admin', ...inA }),
      adminB: await mkUser('admin-b', { role: 'admin', ...inB }),
      teacherB: await mkUser('teacher-b', { role: 'teacher', ...inB }),
      studentB: await mkUser('student-b', { role: 'student', ...inB }),
    };
    const catalog = { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' };
    courseA = await Course.create({ title: 'Tenant Scope A', description: 'A', instructor: users.teacherA._id, published: true, catalog, ...inA });
    courseB = await Course.create({ title: 'Tenant Scope B', description: 'B', instructor: users.teacherB._id, published: true, catalog, ...inB });
    moduleA = await Module.create({ title: 'Mod A', course: courseA._id, published: true, ...inA });
    pageA = await Page.create({ title: 'Page A', module: moduleA._id, content: '<p>a</p>', published: true, ...inA });
    // A legacy row written before schools existed: no rootAccountId at all.
    const { insertedId } = await Course.collection.insertOne({
      title: 'Tenant Scope Legacy',
      description: 'L',
      instructor: users.teacherA._id,
      published: true,
      catalog,
      students: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    legacyCourse = { _id: insertedId };

    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterAll(async () => {
    if (previousScope === undefined) delete process.env.TENANT_QUERY_SCOPE;
    else process.env.TENANT_QUERY_SCOPE = previousScope;
    await User.deleteMany({ email: DOMAIN });
    await Course.collection.deleteMany({ title: /Tenant Scope/ });
    if (moduleA) await Module.deleteMany({ _id: moduleA._id });
    if (pageA) await Page.deleteMany({ _id: pageA._id });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'TSCOPEB' });
  });

  const asA = (req, key) => req.set('Host', 'localhost').query({ account: rootA.code }).set('Authorization', `Bearer ${tokens[key]}`);
  const asB = (req, key) => req.set('Host', HOST_B).set('Authorization', `Bearer ${tokens[key]}`);

  describe('over HTTP', () => {
    it("School A's teacher still reads their own course, module and page", async () => {
      expect((await asA(request(app).get(`/api/courses/${courseA._id}`), 'teacherA')).status).toBe(200);
      expect((await asA(request(app).get(`/api/modules/view/${moduleA._id}`), 'teacherA')).status).toBe(200);
      expect((await asA(request(app).get(`/api/pages/view/${pageA._id}`), 'teacherA')).status).toBe(200);
    });

    it.each(['adminB', 'teacherB', 'studentB'])("%s cannot read School A's course, module or page", async (key) => {
      for (const path of [`/api/courses/${courseA._id}`, `/api/modules/view/${moduleA._id}`, `/api/pages/view/${pageA._id}`]) {
        const res = await asB(request(app).get(path), key);
        expect([403, 404]).toContain(res.status);
        expect(JSON.stringify(res.body)).not.toContain('Tenant Scope A');
        expect(JSON.stringify(res.body)).not.toContain('Page A');
      }
    });

    it("School B's admin cannot delete School A's course", async () => {
      const res = await asB(request(app).delete(`/api/courses/${courseA._id}`), 'adminB');
      expect([403, 404]).toContain(res.status);
      expect(await Course.collection.countDocuments({ _id: courseA._id })).toBe(1);
      expect(await Module.collection.countDocuments({ _id: moduleA._id })).toBe(1);
    });

    it("School B's admin cannot rename School A's page", async () => {
      await asB(request(app).put(`/api/pages/${pageA._id}`), 'adminB').send({ title: 'Hacked' });
      const page = await Page.collection.findOne({ _id: pageA._id });
      expect(page.title).toBe('Page A');
    });

    it("School B's admin cannot add a module to School A's course", async () => {
      const res = await asB(request(app).post('/api/modules'), 'adminB').send({ title: 'From B', course: String(courseA._id) });
      expect(res.status).toBe(404);
      expect(await Module.collection.countDocuments({ course: courseA._id, title: 'From B' })).toBe(0);
    });

    it("School B's teacher cannot add a group set to School A's course", async () => {
      const GroupSet = require('../../../models/GroupSet');
      const res = await asB(request(app).post('/api/groups/sets'), 'teacherB').send({ name: 'From B', courseId: String(courseA._id) });
      expect(res.status).toBe(404);
      expect(await GroupSet.collection.countDocuments({ course: courseA._id })).toBe(0);
    });

    it("School B's admin can still add a module to School B's course", async () => {
      const res = await asB(request(app).post('/api/modules'), 'adminB').send({ title: 'B own', course: String(courseB._id) });
      expect(res.status).toBe(201);
    });

    it("School B's admin still manages School B's own course", async () => {
      expect((await asB(request(app).get(`/api/courses/${courseB._id}`), 'adminB')).status).toBe(200);
    });

    it('a legacy course with no school id is still readable', async () => {
      expect((await asA(request(app).get(`/api/courses/${legacyCourse._id}`), 'teacherA')).status).toBe(200);
    });

    it('TENANT_QUERY_SCOPE=off restores the old behaviour (escape hatch)', async () => {
      // The course read check blocks this on its own unless it is in log mode, so set
      // that too: this test is about the query scope alone.
      const previousMode = process.env.COURSE_ACCESS_MODE;
      process.env.TENANT_QUERY_SCOPE = 'off';
      process.env.COURSE_ACCESS_MODE = 'log';
      try {
        const res = await asB(request(app).get(`/api/modules/view/${moduleA._id}`), 'adminB');
        expect(res.status).toBe(200);
      } finally {
        if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
        else process.env.COURSE_ACCESS_MODE = previousMode;
      }
    });

    it('with the query scope off, the course read check still keeps School B out by default', async () => {
      process.env.TENANT_QUERY_SCOPE = 'off';
      const res = await asB(request(app).get(`/api/modules/view/${moduleA._id}`), 'adminB');
      expect(res.status).toBe(404);
    });
  });

  describe('at the model level', () => {
    const signedIn = (rootAccountId, extra = {}) => (fn) =>
      runWithTenant({ rootAccountId, accountId: rootAccountId, authenticated: true, ...extra }, fn);

    it('find, findOne, count and aggregate only see the signed-in school (plus legacy rows)', async () => {
      await signedIn(rootB._id)(async () => {
        expect(await Course.findById(courseA._id).lean()).toBeNull();
        expect(await Course.findOne({ _id: courseA._id }).lean()).toBeNull();
        const titles = (await Course.find({ title: /Tenant Scope/ }).lean()).map((c) => c.title).sort();
        expect(titles).toEqual(['Tenant Scope B', 'Tenant Scope Legacy']);
        expect(await Course.countDocuments({ title: /Tenant Scope/ })).toBe(2);
        const agg = await Course.aggregate([{ $match: { title: /Tenant Scope/ } }, { $count: 'n' }]);
        expect(agg[0].n).toBe(2);
      });
    });

    it('updates and deletes cannot touch another school', async () => {
      await signedIn(rootB._id)(async () => {
        const upd = await Course.updateOne({ _id: courseA._id }, { $set: { title: 'Hacked' } });
        expect(upd.modifiedCount).toBe(0);
        const del = await Module.deleteMany({ course: courseA._id });
        expect(del.deletedCount).toBe(0);
        expect(await Course.findByIdAndUpdate(courseA._id, { title: 'Hacked' })).toBeNull();
      });
      expect((await Course.collection.findOne({ _id: courseA._id })).title).toBe('Tenant Scope A');
      expect(await Module.collection.countDocuments({ _id: moduleA._id })).toBe(1);
    });

    it("a record cannot be attached to another school's course", async () => {
      await signedIn(rootB._id)(async () => {
        await expect(Module.create({ title: 'Sneaky', course: courseA._id })).rejects.toMatchObject({ code: 'CROSS_TENANT_PARENT', status: 404 });
        // a course id that exists nowhere keeps the old behaviour
        const ghost = await Module.create({ title: 'Ghost', course: new mongoose.Types.ObjectId() });
        expect(ghost._id).toBeDefined();
      });
      expect(await Module.collection.countDocuments({ title: 'Sneaky' })).toBe(0);
    });

    it('populate does not pull in another school\'s documents', async () => {
      const otherSchoolPage = await Page.create({ title: 'Cross', module: moduleA._id, content: 'x', rootAccountId: rootA._id, accountId: rootA._id });
      await signedIn(rootB._id)(async () => {
        expect(await Page.findById(otherSchoolPage._id).populate('module').lean()).toBeNull();
      });
      await Page.deleteOne({ _id: otherSchoolPage._id });
    });

    it('is not applied without a signed-in context (jobs, scripts, sign-in)', async () => {
      expect(await Course.findById(courseA._id).lean()).not.toBeNull();
      await runWithTenant({ rootAccountId: rootB._id }, async () => {
        expect(await Course.findById(courseA._id).lean()).not.toBeNull();
      });
    });

    it('is not applied for platform admins', async () => {
      await signedIn(rootB._id, { isPlatformAdmin: true })(async () => {
        expect(await Course.findById(courseA._id).lean()).not.toBeNull();
      });
    });

    it('a single query can opt out with skipTenantScope', async () => {
      await signedIn(rootB._id)(async () => {
        expect(await Course.findById(courseA._id).setOptions({ skipTenantScope: true }).lean()).not.toBeNull();
      });
    });

    it('string school ids are handled the same as ObjectIds', async () => {
      await signedIn(String(rootB._id))(async () => {
        expect(await Course.findById(courseA._id).lean()).toBeNull();
        expect(await Course.findById(courseB._id).lean()).not.toBeNull();
      });
      expect(mongoose.Types.ObjectId.isValid(String(rootB._id))).toBe(true);
    });
  });
});
