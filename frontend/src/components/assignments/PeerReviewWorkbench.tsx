import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FileText } from 'lucide-react';
import {
  addPeerReviewComment,
  displayName,
  fetchPeerReviewDetail,
  savePeerReviewRubric,
  type PeerReviewAllocation,
  type ReviewedQuestion,
} from '../../services/peerReviewApi';
import { useAuth } from '../../contexts/AuthContext';
import { useFileDownload } from '../../hooks/useFileDownload';
import {
  normalizeSubmissionAttachments,
  type NormalizedFile,
} from '../../utils/fileTypes';
import PeerReviewDocumentPane from './PeerReviewDocumentPane';
import { words } from '../../utils/plainText';

type RubricCriterion = {
  id?: string;
  description?: string;
  points?: number;
  ratings?: { id?: string; description?: string; points?: number }[];
};

const PeerReviewWorkbench: React.FC = () => {
  const { id, prid } = useParams<{ id: string; prid: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { downloadFile } = useFileDownload();
  const [questions, setQuestions] = useState<ReviewedQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allocation, setAllocation] = useState<PeerReviewAllocation | null>(null);
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [rubric, setRubric] = useState<{ criteria?: RubricCriterion[] } | null>(null);
  const [allowDocViewerAnnotate, setAllowDocViewerAnnotate] = useState(true);
  const [anonymous, setAnonymous] = useState(false);
  const [comment, setComment] = useState('');
  const [scores, setScores] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [activeFile, setActiveFile] = useState<NormalizedFile | null>(null);

  const assessorId = useMemo(() => {
    if (!allocation?.assessor) return '';
    return typeof allocation.assessor === 'string'
      ? allocation.assessor
      : String(allocation.assessor._id || '');
  }, [allocation]);

  const canWriteReview = Boolean(user?._id && assessorId && String(user._id) === String(assessorId));
  const isInstructorViewer =
    !canWriteReview && (user?.role === 'teacher' || user?.role === 'admin');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!id || !prid) return;
      setLoading(true);
      setError(null);
      try {
        const data = await fetchPeerReviewDetail(id, prid);
        if (cancelled) return;
        setAllocation(data.allocation);
        setAssignmentTitle(data.assignment?.title || 'Peer review');
        setQuestions(data.assignment?.questions || []);
        setRubric(data.assignment?.rubric || null);
        setAllowDocViewerAnnotate(data.assignment?.allowDocViewerAnnotate !== false);
        setAnonymous(Boolean(data.assignment?.anonymousPeerReviews));
        const existing = (data.allocation?.rubricAssessment || {}) as Record<string, number>;
        setScores(existing);
      } catch (err: unknown) {
        const ax = err as { response?: { data?: { message?: string } }; message?: string };
        if (!cancelled) setError(ax.response?.data?.message || ax.message || 'Failed to load');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, prid]);

  const submission = useMemo(() => {
    if (!allocation?.submission || typeof allocation.submission === 'string') return null;
    return allocation.submission as {
      submissionText?: string;
      files?: Array<string | Record<string, unknown>>;
      fileAssets?: Array<string | Record<string, unknown>>;
      clientFiles?: Array<Record<string, unknown>>;
    };
  }, [allocation]);

  const submissionFiles = useMemo(() => {
    if (!submission) return [];
    return normalizeSubmissionAttachments(submission).map((file) => {
      const badName =
        !file.name ||
        file.name === 'download' ||
        file.name === 'file' ||
        file.name === 'attachment' ||
        !file.name.includes('.');
      if (!badName && file.mimeType) return file;
      const fromClient = (submission.clientFiles || []).find(
        (c) => String(c.fileAssetId || c._id || '') === String(file.fileAssetId || '')
      );
      const originalName = String(
        fromClient?.originalName || fromClient?.name || file.name || 'attachment'
      );
      return {
        ...file,
        name: badName ? originalName : file.name,
        mimeType:
          file.mimeType ||
          (typeof fromClient?.mimeType === 'string' ? fromClient.mimeType : undefined) ||
          (originalName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : file.mimeType),
      };
    });
  }, [submission]);

  /** The classmate's answers, for work written on the page instead of in a file. */
  const answered = useMemo(() => {
    const answers = (submission as { answers?: Record<string, unknown> } | null)?.answers || {};
    return questions.map((question, index) => {
      let value = answers[String(index)];
      if (question.type === 'matching' && typeof value === 'string') {
        try {
          value = JSON.parse(value);
        } catch {
          value = {};
        }
      }
      const lines =
        value && typeof value === 'object'
          ? Object.entries(value).map(([left, right]) => `${question.leftItems[Number(left)] ?? ''}: ${String(right)}`)
          : [String(value || 'No answer')];
      return { question, index, lines };
    });
  }, [submission, questions]);

  useEffect(() => {
    if (!submissionFiles.length) {
      setActiveFile(null);
      return;
    }
    setActiveFile((prev) => {
      if (!prev) return submissionFiles[0];
      const stillThere = submissionFiles.find(
        (f) =>
          (f.fileAssetId && f.fileAssetId === prev.fileAssetId) || f.url === prev.url
      );
      return stillThere || submissionFiles[0];
    });
  }, [submissionFiles]);

  const mergeAllocationUpdate = (updated: PeerReviewAllocation) => {
    setAllocation((prev) => {
      if (!prev) return updated;
      const nextSubmission =
        updated.submission && typeof updated.submission === 'object'
          ? updated.submission
          : prev.submission;
      const nextUser =
        updated.user && typeof updated.user === 'object' ? updated.user : prev.user;
      const nextAssessor =
        updated.assessor && typeof updated.assessor === 'object'
          ? updated.assessor
          : prev.assessor;
      return {
        ...prev,
        ...updated,
        submission: nextSubmission,
        user: nextUser,
        assessor: nextAssessor,
      };
    });
  };

  const onComment = async () => {
    if (!id || !prid || !comment.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await addPeerReviewComment(id, prid, comment.trim());
      mergeAllocationUpdate(updated);
      setComment('');
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to comment');
    } finally {
      setBusy(false);
    }
  };

  const onSaveRubric = async () => {
    if (!id || !prid) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await savePeerReviewRubric(id, prid, scores);
      mergeAllocationUpdate(updated);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to save rubric');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] bg-slate-50 p-6 dark:bg-slate-950">
        <p className="text-sm text-slate-600 dark:text-slate-300">Loading peer review…</p>
      </div>
    );
  }

  return (
    <div
      className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-950"
      data-testid="peer-review-workbench"
    >
      <div className="border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 md:px-6">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold text-slate-900 dark:text-slate-100 md:text-2xl">
              {assignmentTitle}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Reviewing {displayName(allocation?.user)}
              {isInstructorViewer ? (
                <>
                  {' '}
                  · Reviewer {displayName(allocation?.assessor)}
                </>
              ) : null}{' '}
              · Status: <strong>{words(allocation?.workflowState)}</strong>
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-600"
            onClick={() => navigate(-1)}
          >
            Back
          </button>
        </div>
      </div>

      <div className="mx-auto grid max-w-[1400px] gap-4 p-4 md:p-6 lg:h-[calc(100vh-8rem)] lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)] lg:items-stretch">
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto lg:pr-1">
          {error && (
            <p
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              role="alert"
            >
              {error}
            </p>
          )}

          <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            {isInstructorViewer
              ? 'Instructor view — you can read the submission and student peer-review comments. Only the assigned student reviewer can add comments or rubric scores.'
              : rubric?.criteria?.length
                ? 'Read the submission on the right, then complete the rubric and save to finish.'
                : 'Read the submission on the right, then leave at least one comment to finish.'}
            {!isInstructorViewer && (anonymous || !allowDocViewerAnnotate)
              ? ' Annotations are off for anonymous reviews.'
              : ''}
          </p>

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Submission</h2>
            {submission?.submissionText ? (
              <div className="prose mt-3 max-w-none whitespace-pre-wrap text-sm dark:prose-invert">
                {submission.submissionText}
              </div>
            ) : null}
            {answered.length > 0 ? (
              <ol className="mt-3 space-y-3" data-testid="peer-review-answers">
                {answered.map(({ question, index, lines }) => (
                  <li key={index} className="text-sm">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {index + 1}. {question.text}
                    </p>
                    {lines.map((line, i) => (
                      <p key={i} className="mt-1 whitespace-pre-wrap break-words text-slate-700 dark:text-slate-300">
                        {line}
                      </p>
                    ))}
                  </li>
                ))}
              </ol>
            ) : null}
            {submissionFiles.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {submissionFiles.map((file, index) => {
                  const selected =
                    activeFile &&
                    ((file.fileAssetId && file.fileAssetId === activeFile.fileAssetId) ||
                      file.url === activeFile.url);
                  return (
                    <li key={file.fileAssetId || file.url || index}>
                      <button
                        type="button"
                        onClick={() => setActiveFile(file)}
                        className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
                          selected
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                            : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-100'
                        }`}
                      >
                        <FileText className="h-4 w-4 shrink-0 opacity-70" />
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {file.name || `File ${index + 1}`}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : !submission?.submissionText && !answered.length ? (
              <p className="mt-2 text-sm text-slate-500">No submission content available.</p>
            ) : null}
            {activeFile ? (
              <button
                type="button"
                className="mt-3 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                onClick={() =>
                  void downloadFile(activeFile.url, activeFile.name, activeFile.fileAssetId)
                }
              >
                Download selected file
              </button>
            ) : null}
          </section>

          {rubric?.criteria?.length ? (
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Rubric</h2>
              <ul className="mt-3 space-y-3">
                {rubric.criteria.map((c, idx) => {
                  const key = String(c.id || idx);
                  return (
                    <li key={key} className="text-sm">
                      <div className="font-medium">{c.description || `Criterion ${idx + 1}`}</div>
                      {canWriteReview ? (
                        <>
                          <input
                            type="number"
                            min={0}
                            max={c.points ?? 100}
                            value={scores[key] ?? ''}
                            onChange={(e) =>
                              setScores((prev) => ({
                                ...prev,
                                [key]: Number(e.target.value) || 0,
                              }))
                            }
                            className="mt-1 w-28 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-900"
                            aria-label={`Score for ${c.description || key}`}
                          />
                          <span className="ml-2 text-slate-500">/ {c.points ?? '?'}</span>
                        </>
                      ) : (
                        <p className="mt-1 text-slate-600 dark:text-slate-300">
                          {scores[key] != null ? `${scores[key]} / ${c.points ?? '?'}` : 'Not scored yet'}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              {canWriteReview ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSaveRubric()}
                  className="mt-3 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
                >
                  Save rubric
                </button>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Comments</h2>
            <p className="mt-1 text-xs text-slate-500">
              {canWriteReview
                ? 'Keep the document open on the right while you write feedback.'
                : 'Peer-review comments from the assigned student reviewer.'}
            </p>
            <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto text-sm">
              {(allocation?.comments || []).map((c, i) => (
                <li key={c._id || i} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                  {c.body}
                </li>
              ))}
              {!allocation?.comments?.length && (
                <li className="text-slate-500">No comments yet.</li>
              )}
            </ul>
            {canWriteReview ? (
              <>
                <textarea
                  className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-950"
                  rows={5}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Leave a peer review comment"
                  aria-label="Peer review comment"
                />
                <button
                  type="button"
                  disabled={busy || !comment.trim()}
                  onClick={() => void onComment()}
                  className="mt-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                >
                  Send comment
                </button>
              </>
            ) : null}
          </section>
        </div>

        <div className="min-h-[28rem] lg:min-h-0">
          <PeerReviewDocumentPane
            files={submissionFiles}
            activeFile={activeFile}
            onSelectFile={setActiveFile}
          />
        </div>
      </div>
    </div>
  );
};

export default PeerReviewWorkbench;
