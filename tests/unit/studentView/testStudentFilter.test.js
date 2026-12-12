/**
 * Phase 4 — Test Student analytics / roster filter helpers (P4-T4).
 */
const {
  isTestStudentUser,
  excludeTestStudentSubmissions,
  excludeTestStudentIds,
  orderIdsTestStudentsLast,
  loadTestStudentIdSet,
} = require('../../../services/studentView/testStudentFilter.service');

describe('testStudentFilter.service (Phase 4)', () => {
  it('detects Test Student users', () => {
    expect(isTestStudentUser({ isTestStudent: true })).toBe(true);
    expect(isTestStudentUser({ isTestStudent: false })).toBe(false);
    expect(isTestStudentUser(null)).toBe(false);
  });

  it('P4-T4: excludes Test Student submissions from analytics lists', () => {
    const rows = [
      { _id: 's1', grade: 90, student: { _id: 'u1', isTestStudent: false } },
      { _id: 's2', grade: 100, student: { _id: 'sv', isTestStudent: true } },
      { _id: 's3', grade: 80, student: { _id: 'u2' } },
    ];
    const filtered = excludeTestStudentSubmissions(rows);
    expect(filtered.map((r) => r._id)).toEqual(['s1', 's3']);
  });
});

describe('testStudentFilter with mongo (Phase 4)', () => {
  const mongoose = require('mongoose');
  const { createMongoMemoryServer } = require('../../mongoMemoryServer');
  let mongoServer;
  let User;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  it('excludeTestStudentIds drops isTestStudent users', async () => {
    const real = await User.create({
      firstName: 'Real',
      lastName: 'Stu',
      email: 'real.filter@sv.com',
      password: 'Password1!',
      role: 'student',
    });
    const test = await User.create({
      firstName: 'Test',
      lastName: 'Student',
      email: 'test.filter@studentview.com',
      password: 'Password1!',
      role: 'student',
      isTestStudent: true,
    });
    const out = await excludeTestStudentIds([real._id, test._id]);
    expect(out.map(String)).toEqual([String(real._id)]);
  });

  it('orderIdsTestStudentsLast moves Test Students to the end', async () => {
    const a = await User.create({
      firstName: 'A',
      lastName: 'Real',
      email: 'a.filter@sv.com',
      password: 'Password1!',
      role: 'student',
    });
    const t = await User.create({
      firstName: 'Test',
      lastName: 'Student',
      email: 't.filter@studentview.com',
      password: 'Password1!',
      role: 'student',
      isTestStudent: true,
    });
    const b = await User.create({
      firstName: 'B',
      lastName: 'Real',
      email: 'b.filter@sv.com',
      password: 'Password1!',
      role: 'student',
    });
    const ordered = await orderIdsTestStudentsLast([t._id, a._id, b._id]);
    expect(ordered.map(String)).toEqual([String(a._id), String(b._id), String(t._id)]);
    const set = await loadTestStudentIdSet([a._id, t._id]);
    expect(set.has(String(t._id))).toBe(true);
    expect(set.has(String(a._id))).toBe(false);
  });
});
