// A team hands in one piece of work: every member may open the files and the feedback, nobody else.
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../helpers');
const Group = require('../../models/Group');
const Submission = require('../../models/Submission');
const FileAsset = require('../../models/fileAsset.model');
const Course = require('../../models/course.model');
const Assignment = require('../../models/Assignment');
const service = require('../../services/fileAccess.service');
const { assertCanReadAnnotations } = require('../../services/docviewer/permissions.service');

const id = () => new mongoose.Types.ObjectId();
const [teacher, asha, bala, dev, root, course, assignment, group, submission] = Array.from({ length: 9 }, id);
const student = (_id) => ({ _id, role: 'student', rootAccountId: root });
const own = { rootAccountId: root, accountId: root };
let files;

describe('files handed in by a team', () => {
  beforeAll(async () => {
    await waitForMongoConnection();
    await Course.collection.insertOne({ _id: course, ...own, title: 'Science', instructor: teacher, students: [asha, bala, dev] });
    await Assignment.collection.insertOne({ _id: assignment, ...own, title: 'Model', course, gradeReleaseMode: 'immediate' });
    await Group.collection.insertOne({ _id: group, ...own, name: 'Team 1', course, groupId: `team-${group}`, members: [asha, bala] });
    await Submission.collection.insertOne({ _id: submission, ...own, assignment, student: asha, group, grade: 8 });
    files = {};
    for (const category of ['submission', 'feedback']) {
      files[category] = id();
      await FileAsset.collection.insertOne({ _id: files[category], ...own, category, courseId: course, assignmentId: assignment, submissionId: submission, uploadedBy: asha, isDeleted: false, scanStatus: 'clean', storageKey: String(files[category]) });
    }
  });
  afterAll(async () => {
    await Promise.all([[Course, course], [Assignment, assignment], [Group, group], [Submission, submission]].map(([M, _id]) => M.collection.deleteOne({ _id })));
    await FileAsset.collection.deleteMany({ submissionId: submission });
  });

  const open = (who, category) => service.assertCanAccessFileAsset(student(who), files[category]);

  it.each(['submission', 'feedback'])('lets the whole team open a %s file, and nobody else', async (category) => {
    await expect(open(asha, category)).resolves.toMatchObject({ asset: expect.anything() });
    await expect(open(bala, category)).resolves.toMatchObject({ asset: expect.anything() });
    await expect(open(dev, category)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('shows the teacher\'s marks on the file to the team only', async () => {
    const read = (who) => assertCanReadAnnotations(student(who), files.submission, { submissionId: submission });
    await expect(read(bala)).resolves.toBeTruthy();
    await expect(read(dev)).rejects.toMatchObject({ statusCode: 403 });
  });
});
