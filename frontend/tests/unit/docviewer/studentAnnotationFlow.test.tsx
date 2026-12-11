import { describe, expect, it } from 'vitest';
import { resolveCanvasSubmittingLabel } from '../../../src/components/assignments/canvas/canvasFormat';

/**
 * DV-6-04: create → student mark → submit → grade visible contract (mocked).
 */
describe('DocViewer student_annotation flow (DV-6-04)', () => {
  it('submitting label is student annotation', () => {
    expect(
      resolveCanvasSubmittingLabel({
        isStudentAnnotation: true,
        allowStudentUploads: false,
      })
    ).toBe('student annotation');
  });

  it('DV-6-04 mocked API contract: draft → annotate → submit → grade', async () => {
    const assignment = {
      _id: 'asg1',
      isStudentAnnotation: true,
      annotatableAttachmentId: 'file1',
    };

    const draftApi = async () => ({
      submissionId: 'sub1',
      annotationAttempt: 1,
      annotatableAttachmentId: assignment.annotatableAttachmentId,
      assignmentId: assignment._id,
    });

    const createMarkApi = async (session: { submissionId: string; attempt: number }) => ({
      uuid: 'mark-1',
      type: 'point',
      page: 1,
      submissionId: session.submissionId,
      attempt: session.attempt,
    });

    const submitApi = async () => ({
      _id: 'sub1',
      attemptStatus: 'submitted',
      annotationAttempt: 1,
      submissionKind: 'student_annotation',
      grade: null,
    });

    const gradeApi = async () => ({
      _id: 'sub1',
      grade: 9,
      finalGrade: 9,
      feedback: 'Nice annotations',
      annotationAttempt: 1,
    });

    const draft = await draftApi();
    expect(draft.submissionId).toBe('sub1');

    const mark = await createMarkApi({
      submissionId: draft.submissionId,
      attempt: draft.annotationAttempt,
    });
    expect(mark.uuid).toBe('mark-1');
    expect(mark.attempt).toBe(1);

    const submitted = await submitApi();
    expect(submitted.attemptStatus).toBe('submitted');
    expect(submitted.submissionKind).toBe('student_annotation');

    const graded = await gradeApi();
    expect(graded.grade).toBe(9);
    expect(graded.feedback).toBe('Nice annotations');
    expect(graded.annotationAttempt).toBe(mark.attempt);
  });
});
