import React, { useState } from 'react';
import ConfirmationModal from '../common/ConfirmationModal';
import { DocViewerAnnotateButton } from '../../features/docviewer';
import { ensureStudentAnnotationDraft } from '../../features/docviewer/api/docviewerApi';
import type { NormalizedFile } from '../../utils/fileTypes';

export type AnnotationSubmission = {
  _id?: string;
  attemptStatus?: string;
  annotationAttempt?: number;
  /** A second try that is started but not handed in. */
  annotationDraftAttempt?: number | null;
  canTryAgain?: boolean;
};

type Props = {
  assignmentId: string;
  files: NormalizedFile[];
  submission?: AnnotationSubmission | null;
  preview?: boolean;
  submitting?: boolean;
  onOpen: (target: { fileAssetId: string; submissionId?: string; attempt: number; title: string }) => void;
  onNewTry: (attempt: number) => void;
  onSubmit: () => void;
  onError: (message: string) => void;
};

const buttonClass =
  'inline-flex items-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';

/**
 * The teacher's sheet a student marks their answers on. Handed-in work only opens to read;
 * another try is a separate step, and the first work stays handed in until the new one is submitted.
 */
export default function StudentAnnotationSection({
  assignmentId,
  files,
  submission,
  preview = false,
  submitting = false,
  onOpen,
  onNewTry,
  onSubmit,
  onError,
}: Props) {
  const [asking, setAsking] = useState(false);
  const handedIn = !preview && submission?.attemptStatus === 'submitted';
  const newTry = handedIn && submission?.canTryAgain ? submission.annotationDraftAttempt : null;

  const openDraft = async (file: NormalizedFile, newAttempt = false) => {
    if (preview) return;
    try {
      const draft = await ensureStudentAnnotationDraft(assignmentId, { newAttempt });
      if (handedIn) onNewTry(draft.annotationAttempt);
      onOpen({
        fileAssetId: file.fileAssetId || draft.annotatableAttachmentId,
        submissionId: draft.submissionId,
        attempt: draft.annotationAttempt,
        title: file.name || 'Your work',
      });
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      onError(ax.response?.data?.message || ax.message || 'Could not open the sheet');
    }
  };

  let hint = 'Open the course file, add your marks, then submit this assignment.';
  if (newTry) hint = 'You have started another try. Your first work stays handed in until you submit the new one.';
  else if (handedIn) hint = 'You have handed this in.';

  return (
    <div
      className="mt-6 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
      data-testid="student-annotation-section"
    >
      <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">
        {handedIn ? 'Your work' : 'Annotate document'}
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{hint}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {files.map((file) =>
          handedIn ? (
            <React.Fragment key={file.fileAssetId}>
              <DocViewerAnnotateButton
                file={file}
                label="See my work"
                onClick={(f) =>
                  onOpen({
                    fileAssetId: f.fileAssetId!,
                    submissionId: submission?._id,
                    attempt: submission?.annotationAttempt || 1,
                    title: f.name || 'Your work',
                  })
                }
              />
              {newTry ? (
                <>
                  <button type="button" className={buttonClass} onClick={() => void openDraft(file)}>
                    Continue my new try
                  </button>
                  <button type="button" className={buttonClass} onClick={onSubmit} disabled={submitting}>
                    {submitting ? 'Submitting...' : 'Submit my new try'}
                  </button>
                </>
              ) : submission?.canTryAgain ? (
                <button type="button" className={buttonClass} onClick={() => setAsking(true)}>
                  Try again
                </button>
              ) : null}
              <ConfirmationModal
                isOpen={asking}
                onClose={() => setAsking(false)}
                onConfirm={() => {
                  setAsking(false);
                  void openDraft(file, true);
                }}
                title="Try again?"
                message="You start with a clean sheet. The work you handed in stays with your teacher until you submit the new one."
                variant="info"
                confirmText="Start a new try"
                cancelText="Cancel"
              />
            </React.Fragment>
          ) : (
            <DocViewerAnnotateButton
              key={file.fileAssetId}
              file={file}
              label={`Annotate ${file.name || 'document'}`}
              onClick={(f) => void openDraft(f)}
            />
          )
        )}
      </div>
    </div>
  );
}
