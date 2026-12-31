// "Mark on this sheet" assignments: opening the sheet must never disturb work that is handed in.
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../helpers');
const Course = require('../../models/course.model');
const Module = require('../../models/module.model');
const Assignment = require('../../models/Assignment');
const Submission = require('../../models/Submission');
const FileAsset = require('../../models/fileAsset.model');
const DocumentAnnotation = require('../../models/documentAnnotation.model');
const SubmissionVersion = require('../../models/submissionVersion.model');
const { ensureDraftSubmission } = require('../../services/docviewer/studentAnnotation.service');
const { canAnnotateAsset } = require('../../services/docviewer/permissions.service');
const { createSubmission, getStudentSubmission } = require('../../controllers/submission.controller');

const id = () => new mongoose.Types.ObjectId();
const [teacher, asha, root, course, sheet, chapter] = Array.from({ length: 6 }, id);
const own = { rootAccountId: root, accountId: root };
const student = { _id: asha, role: 'student', firstName: 'Asha', lastName: 'Shah', ...own };
const day = 86400000;
let assignment;

const run = async (handler, req) => {
  const res = { statusCode: 200, setHeader() {}, set() {}, getHeader() {}, locals: {} };
  res.status = (code) => { res.statusCode = code; return res; };
  await new Promise((done, fail) => {
    res.json = (body) => { res.body = body; done(); return res; };
    Promise.resolve(handler({ user: student, headers: {}, get: () => undefined, header: () => undefined, body: {}, params: {}, query: {}, ...req }, res)).catch(fail);
  });
  return res;
};
const submit = () => run(createSubmission, { body: { assignment: String(assignment), answers: {} } });
const view = () => run(getStudentSubmission, { params: { assignmentId: String(assignment) } });
const saved = () => Submission.findOne({ assignment }).setOptions({ skipTenantScope: true }).lean();
const draw = async (submission, attempt) => DocumentAnnotation.collection.insertOne({ ...own, uuid: String(id()), fileAsset: sheet, submission, attempt, createdBy: asha, type: 'point', page: 1, geometry: { x: 0.1, y: 0.1 }, comments: [], deletedAt: null });

describe('another try at a sheet that is handed in', () => {
  beforeAll(async () => {
    await waitForMongoConnection();
    await Course.collection.insertOne({ _id: course, ...own, title: 'Maths', instructor: teacher, students: [asha], published: true });
    await Module.collection.insertOne({ _id: chapter, ...own, title: 'Fractions', course, published: true });
    await FileAsset.collection.insertOne({ _id: sheet, ...own, category: 'assignment', courseId: course, uploadedBy: teacher, isDeleted: false, mimeType: 'application/pdf', originalName: 'sheet.pdf', storageKey: String(sheet) });
  });
  beforeEach(async () => {
    assignment = id();
    await Assignment.collection.insertOne({ _id: assignment, ...own, title: 'Fractions', module: chapter, published: true, isStudentAnnotation: true, annotatableAttachmentId: sheet, fileAssets: [sheet], gradeReleaseMode: 'immediate', availableFrom: new Date(Date.now() - day), dueDate: new Date(Date.now() + day), lockAfterDue: false, totalPoints: 8, questions: [] });
    const draft = await ensureDraftSubmission(student, assignment);
    await draw(new mongoose.Types.ObjectId(draft.submissionId), 1);
    expect((await submit()).statusCode).toBe(200);
  });
  afterEach(async () => {
    await Promise.all([Assignment.collection.deleteOne({ _id: assignment }), Submission.collection.deleteMany({ assignment }), SubmissionVersion.collection.deleteMany({ assignment })]);
  });
  afterAll(async () => {
    await Promise.all([Course.collection.deleteOne({ _id: course }), Module.collection.deleteOne({ _id: chapter }), FileAsset.collection.deleteOne({ _id: sheet }), DocumentAnnotation.collection.deleteMany({ fileAsset: sheet })]);
  });

  it('is not started by opening the sheet', async () => {
    await expect(ensureDraftSubmission(student, assignment)).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_HANDED_IN' });
    expect(await saved()).toMatchObject({ attemptStatus: 'submitted', annotationAttempt: 1 });
  });

  it('waits beside the first work until it is submitted, and then replaces it', async () => {
    const draft = await ensureDraftSubmission(student, assignment, { newAttempt: true });
    expect(draft.annotationAttempt).toBe(2);
    expect(await saved()).toMatchObject({ attemptStatus: 'submitted', annotationAttempt: 1 });
    const asset = await FileAsset.findById(sheet).setOptions({ skipTenantScope: true }).lean();
    const may = (attempt) => canAnnotateAsset(student, asset, null, { submissionId: draft.submissionId, attempt });
    expect([await may(1), await may(2)]).toEqual([false, true]);

    const empty = await submit();
    expect([empty.statusCode, empty.body.message]).toEqual([400, expect.stringMatching(/empty/)]);

    await draw(new mongoose.Types.ObjectId(draft.submissionId), 2);
    expect((await submit()).statusCode).toBe(200);
    expect(await saved()).toMatchObject({ attemptStatus: 'submitted', annotationAttempt: 2, annotationDraftAttempt: null });
    expect(await SubmissionVersion.findOne({ assignment }).sort({ version: -1 }).lean()).toMatchObject({ annotationAttempt: 1 });
  });

  it('handing in twice changes nothing', async () => {
    const before = await saved();
    expect((await submit()).statusCode).toBe(409);
    expect((await saved()).submittedAt).toEqual(before.submittedAt);
  });

  it.each([
    ['marked', () => Submission.collection.updateOne({ assignment }, { $set: { grade: 4, gradedAt: new Date() } })],
    ['past due', () => Assignment.collection.updateOne({ _id: assignment }, { $set: { dueDate: new Date(Date.now() - 1000) } })],
  ])('is refused once the work is %s', async (_, change) => {
    expect((await view()).body.canTryAgain).toBe(true);
    await ensureDraftSubmission(student, assignment, { newAttempt: true });
    await change();
    expect((await view()).body.canTryAgain).toBe(false);
    await expect(ensureDraftSubmission(student, assignment, { newAttempt: true })).rejects.toMatchObject({ statusCode: 409 });
    expect((await submit()).statusCode).toBe(409);
    expect((await saved()).annotationAttempt).toBe(1);
  });
});
