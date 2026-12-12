const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /announcement-files\.example\.com/i;

describe('GET /api/courses/:courseId/announcements — attachment names', () => {
  let app;
  let User;
  let Course;
  let Announcement;
  let FileAsset;
  let course;
  let asset;
  let tokens;

  const mkUser = (fields) => User.create({ firstName: 'T', lastName: 'U', password: 'Password1!', ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Announcement = require('../../../models/announcement.model');
    FileAsset = require('../../../models/fileAsset.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: 'Announcement Files Course' });
    if (asset) await FileAsset.deleteOne({ _id: asset._id });
    const root = await ensureDefaultRootAccount();
    const inRoot = { rootAccountId: root._id, accountId: root._id };
    const teacher = await mkUser({ email: 'teacher@announcement-files.example.com', role: 'teacher', ...inRoot });
    const student = await mkUser({ email: 'student@announcement-files.example.com', role: 'student', ...inRoot });
    course = await Course.create({
      title: 'Announcement Files Course', description: 'x', instructor: teacher._id, students: [student._id], published: true, ...inRoot,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });
    asset = await FileAsset.create({
      storageKey: `qa-announcement-files/${Date.now()}-${Math.random()}/handout.pdf`, provider: 'local', path: 'uploads/qa/handout.pdf', originalName: 'handout.pdf',
      mimeType: 'application/pdf', size: 42, uploadedBy: teacher._id, category: 'announcement', courseId: course._id, ...inRoot,
    });
    await Announcement.create({
      title: 'With file', body: '<p>See attached</p>', course: course._id, author: teacher._id, postTo: 'all',
      fileAssets: [asset._id], attachments: [`/api/files/${asset._id}/download`], ...inRoot,
    });
    await Announcement.create({ title: 'No file', body: '<p>Plain</p>', course: course._id, author: teacher._id, postTo: 'all', ...inRoot });
    tokens = { teacher: teacher.getSignedJwtToken(), student: student.getSignedJwtToken() };
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: 'Announcement Files Course' });
    if (asset) await FileAsset.deleteOne({ _id: asset._id });
  });

  test.each(['teacher', 'student'])('%s gets attachmentFiles with the original file name', async (who) => {
    const res = await request(app).get(`/api/courses/${course._id}/announcements`).set('Authorization', `Bearer ${tokens[who]}`);
    expect(res.status).toBe(200);
    const withFile = res.body.data.find((a) => a.title === 'With file');
    const noFile = res.body.data.find((a) => a.title === 'No file');
    expect(withFile.attachmentFiles).toHaveLength(1);
    expect(withFile.attachmentFiles[0]).toMatchObject({ fileAssetId: String(asset._id), originalName: 'handout.pdf', mimeType: 'application/pdf' });
    expect(withFile.attachmentFiles[0].url).toContain(String(asset._id));
    expect(withFile.author.firstName).toBe('T');
    expect(noFile.attachmentFiles).toEqual([]);
  });

  test('a deleted file is left out', async () => {
    await FileAsset.updateOne({ _id: asset._id }, { isDeleted: true });
    const res = await request(app).get(`/api/courses/${course._id}/announcements`).set('Authorization', `Bearer ${tokens.student}`);
    expect(res.body.data.find((a) => a.title === 'With file').attachmentFiles).toEqual([]);
  });
});
