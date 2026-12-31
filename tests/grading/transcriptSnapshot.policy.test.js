/**
 * Transcript historical reproducibility: policy change must not alter frozen transcript rows.
 */
const mongoose = require('mongoose');
const express = require('express');
const request = require('supertest');
const { createMongoMemoryServer } = require('../mongoMemoryServer');
const { seedGradingContractE2E } = require('./e2eContractSeed');
const InstitutionGradingPolicy = require('../../models/institutionGradingPolicy.model');
const StudentCourseGradeSnapshot = require('../../models/studentCourseGradeSnapshot.model');
const Course = require('../../models/course.model');
const User = require('../../models/user.model');
const gradingPolicySnapshotService = require('../../services/gradingPolicySnapshot.service');
const gradeLifecycleService = require('../../services/gradeLifecycle.service');
const gradingPolicyService = require('../../services/gradingPolicy.service');

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/reports', require('../../routes/reports.routes'));
  app.use('/api/grading-policy', require('../../routes/gradingPolicy.routes'));
  return app;
}

describe('transcript policy snapshots', () => {
  let mongoServer;
  let app;
  let contract;

  const transcriptRow = async () => {
    const res = await request(app)
      .get('/api/reports/transcript?term=Spring&year=2025')
      .set('Authorization', `Bearer ${contract.studentToken}`);
    return res.body.data.courses.find((c) => c.courseId === contract.courseId);
  };

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    process.env.MONGODB_URI = mongoServer.getUri();
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-jwt';
    await mongoose.connect(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();
    app = createApp();
    contract = await seedGradingContractE2E();
  }, 120000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase().catch(() => {});
      await mongoose.disconnect();
    }
    if (mongoServer) await mongoServer.stop();
  });

  it('does not lock a grade when an unfinalised transcript is opened', async () => {
    const res = await request(app)
      .get('/api/reports/transcript?term=Spring&year=2025')
      .set('Authorization', `Bearer ${contract.studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.courses.find((c) => c.courseId === contract.courseId).fromFrozenSnapshot).toBe(false);
    expect(await StudentCourseGradeSnapshot.countDocuments({ course: contract.courseId })).toBe(0);
  });

  it('shows and finalises the latest grade over one locked early', async () => {
    const live = await transcriptRow();
    const { snapshot } = await gradingPolicySnapshotService.persistTranscriptSnapshot({
      studentId: contract.studentId,
      courseId: contract.courseId,
      term: 'Spring',
      year: 2025,
      finalPercent: 1,
      letterGrade: 'F',
      snapshotBundle: await gradingPolicySnapshotService.buildSnapshotForCourse(
        await Course.findById(contract.courseId).lean()
      ),
      lifecycleStatus: null,
    });
    expect((await transcriptRow()).finalGrade).toBeCloseTo(live.finalGrade, 4);

    const admin = await User.create({
      firstName: 'Registrar',
      lastName: 'Admin',
      email: `registrar.snapshot.${Date.now()}@example.com`,
      password: 'password123',
      role: 'admin',
    });
    await gradeLifecycleService.transitionToFinalized(contract.courseId, admin);

    const rows = await StudentCourseGradeSnapshot.find({
      student: contract.studentId,
      course: contract.courseId,
      isCurrent: true,
    }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].finalPercent).toBeCloseTo(live.finalGrade, 4);
    expect(rows[0].lifecycleStatus).toBe('FINALIZED');
    expect((await StudentCourseGradeSnapshot.findById(snapshot._id).lean()).isCurrent).toBe(false);
  });

  it('lists a finalised transcript grade that no longer matches the marks, and changes nothing', async () => {
    const row = await StudentCourseGradeSnapshot.findOne({ course: contract.courseId, isCurrent: true }).lean();
    const set = (finalPercent) =>
      StudentCourseGradeSnapshot.collection.updateOne({ _id: row._id }, { $set: { finalPercent } });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { run } = require('../../scripts/ops/list-transcript-grades-to-check');
    expect(await run()).toBe(0);
    await set(1);
    expect(await run()).toBe(1);
    log.mockRestore();
    expect((await StudentCourseGradeSnapshot.findById(row._id).lean()).finalPercent).toBe(1);
    await set(row.finalPercent);
  });

  it('keeps a finalised transcript grade when the institution policy changes', async () => {
    const first = await request(app)
      .get('/api/reports/transcript?term=Spring&year=2025')
      .set('Authorization', `Bearer ${contract.studentToken}`);

    expect(first.status).toBe(200);
    const row = first.body.data.courses.find((c) => c.courseId === contract.courseId);
    expect(row).toBeDefined();
    const frozenPercent = row.finalGrade;
    const frozenLetter = row.letterGrade;
    expect(row.gradingPolicyHash).toBeTruthy();

    const snap = await StudentCourseGradeSnapshot.findOne({
      student: contract.studentId,
      course: contract.courseId,
      term: 'Spring',
      year: 2025,
    });
    expect(snap).toBeTruthy();
    expect(snap.frozen).toBe(true);

    const inst = await InstitutionGradingPolicy.getPolicy();
    await gradingPolicyService.updateInstitutionPolicy(
      {
        ...inst.policy,
        latePenalty: {
          ...inst.policy.latePenalty,
          enabled: true,
          perDayPercent: 99,
        },
      },
      contract.teacherId
    );

    const second = await request(app)
      .get('/api/reports/transcript?term=Spring&year=2025')
      .set('Authorization', `Bearer ${contract.studentToken}`);

    expect(second.status).toBe(200);
    const row2 = second.body.data.courses.find((c) => c.courseId === contract.courseId);
    expect(row2.finalGrade).toBeCloseTo(frozenPercent, 4);
    expect(row2.letterGrade).toBe(frozenLetter);
    expect(row2.fromFrozenSnapshot).toBe(true);
  });
});
