import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StudentAnnotationSection from '../../../src/components/assignments/StudentAnnotationSection';
import { ensureStudentAnnotationDraft } from '../../../src/features/docviewer/api/docviewerApi';

vi.mock('../../../src/features/docviewer/api/docviewerApi', () => ({ ensureStudentAnnotationDraft: vi.fn() }));

const file = { fileAssetId: 'f1', name: 'sheet.pdf', url: '/f1', mimeType: 'application/pdf' };
const show = (submission: object | null) => {
  const props = { onOpen: vi.fn(), onNewTry: vi.fn(), onSubmit: vi.fn(), onError: vi.fn() };
  render(<StudentAnnotationSection assignmentId="a1" files={[file]} submission={submission} {...props} />);
  return props;
};

describe('the sheet a student marks', () => {
  beforeEach(() => {
    vi.mocked(ensureStudentAnnotationDraft).mockReset().mockResolvedValue({
      submissionId: 's1', annotationAttempt: 2, annotatableAttachmentId: 'f1', assignmentId: 'a1',
    });
  });

  it('only opens handed-in work to read', async () => {
    const { onOpen } = show({ _id: 's1', attemptStatus: 'submitted', annotationAttempt: 1, canTryAgain: false });
    expect(screen.queryByRole('button', { name: /annotate|try again/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'See my work' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ submissionId: 's1', attempt: 1 }));
    expect(ensureStudentAnnotationDraft).not.toHaveBeenCalled();
  });

  it('asks before it starts another try', async () => {
    const { onOpen, onNewTry } = show({ _id: 's1', attemptStatus: 'submitted', annotationAttempt: 1, canTryAgain: true });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(ensureStudentAnnotationDraft).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Start a new try' }));
    expect(ensureStudentAnnotationDraft).toHaveBeenCalledWith('a1', { newAttempt: true });
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ attempt: 2 })));
    expect(onNewTry).toHaveBeenCalledWith(2);
  });

  it('offers to submit a try that is under way', async () => {
    const { onSubmit } = show({ _id: 's1', attemptStatus: 'submitted', annotationAttempt: 1, annotationDraftAttempt: 2, canTryAgain: true });
    await userEvent.click(screen.getByRole('button', { name: 'Submit my new try' }));
    expect(onSubmit).toHaveBeenCalled();
  });
});
