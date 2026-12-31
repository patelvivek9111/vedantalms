const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');
const Submission = require('../../../models/Submission');
const Assignment = require('../../../models/Assignment');
const FileAsset = require('../../../models/fileAsset.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: jest.fn() }));
jest.mock('../../../models/Assignment', () => ({ findById: jest.fn() }));
jest.mock('../../../models/fileAsset.model', () => ({ find: jest.fn() }));

const student = { _id: 'asha', role: 'student' };
const teacher = { _id: 'kavita', role: 'teacher' };
const at = (minute) => new Date(Date.UTC(2026, 11, 31, 10, minute));
const mark = (uuid, createdBy, minute, comments = []) => ({
  uuid, createdBy, createdAt: at(minute), type: 'point', page: 1, geometry: {}, attempt: 1, comments,
});
const comment = (uuid, author, minute) => ({ uuid, author, body: uuid, createdAt: at(minute) });
const copy = (metadata, minute = 30) => ({ createdAt: at(minute), metadata });

function workIs(submission, copies = []) {
  Submission.findById.mockReturnValue({ lean: async () => ({ student: 'asha', assignment: 'a1', grade: 7, ...submission }) });
  FileAsset.find.mockReturnValue({ select: () => ({ lean: async () => copies }) });
}
const released = { gradesReleasedAt: at(40), teacherFeedbackFileAssets: ['copy'] };
const seenBy = async (user) => (await annotationService.listAnnotations(user, 's')).map((a) => a.uuid);

describe("teacher's marks reach the student once sent as feedback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sessionService.loadSessionAsset.mockResolvedValue({
      session: { id: 's', fileAssetId: 'sheet', submissionId: 'sub', attempt: 1 },
    });
    Assignment.findById.mockReturnValue({ select: () => ({ lean: async () => ({ gradeReleaseMode: 'manual' }) }) });
    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({
        lean: async () => [
          mark('answer', 'asha', 1, [comment('note', 'kavita', 20), comment('late note', 'kavita', 50)]),
          mark('tick', 'kavita', 20),
          mark('late tick', 'kavita', 50),
        ],
      }),
    });
  });

  it('flags which marks and comments the student made', async () => {
    workIs({});
    const rows = await annotationService.listAnnotations(teacher, 's');
    expect(rows.map((r) => r.fromStudent)).toEqual([true, false, false]);
    expect(rows[0].comments.map((c) => c.fromStudent)).toEqual([false, false]);
  });

  it('hides them until they are sent, even with the grade released', async () => {
    workIs({ gradesReleasedAt: at(40) });
    const rows = await annotationService.listAnnotations(student, 's');
    expect(rows.map((r) => r.uuid)).toEqual(['answer']);
    expect(rows[0].comments).toEqual([]);
  });

  it('hides them until the grade is released, even when sent', async () => {
    workIs({ teacherFeedbackFileAssets: ['copy'] }, [copy({ marksAt: at(30) })]);
    expect(await seenBy(student)).toEqual(['answer']);
  });

  it('shows what was sent, and holds what was added after', async () => {
    workIs(released, [copy({ sourceFileAssetId: 'sheet', marksAt: at(30) })]);
    const rows = await annotationService.listAnnotations(student, 's');
    expect(rows.map((r) => r.uuid)).toEqual(['answer', 'tick']);
    expect(rows[0].comments.map((c) => c.uuid)).toEqual(['note']);
  });

  it('counts copies sent before the source file was recorded', async () => {
    workIs(released, [copy({})]);
    expect(await seenBy(student)).toEqual(['answer', 'tick']);
  });

  it('does not count a copy of another file', async () => {
    workIs(released, [copy({ sourceFileAssetId: 'other', marksAt: at(30) })]);
    expect(await seenBy(student)).toEqual(['answer']);
  });

  it('a student cannot reply to a mark that has not been sent', async () => {
    workIs({});
    const save = jest.fn();
    DocumentAnnotation.findOne.mockResolvedValue({ ...mark('tick', 'kavita', 20), save });
    await expect(annotationService.addComment(student, 's', 'tick', { body: 'hi' })).rejects.toMatchObject({ statusCode: 404 });
    expect(save).not.toHaveBeenCalled();
  });
});
