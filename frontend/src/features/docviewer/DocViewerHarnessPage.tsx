import React from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { isDocViewerAnnotationsEnabled } from './flags';
import DocViewerApp from './DocViewerApp';

/**
 * Flag-gated Phase 1 harness.
 * Route: /docviewer/dev/:fileAssetId
 * Not wired into grading chips — Eye preview stays on FilePreviewModal.
 */
const DocViewerHarnessPage: React.FC = () => {
  const { fileAssetId } = useParams<{ fileAssetId: string }>();
  const [params] = useSearchParams();

  if (!isDocViewerAnnotationsEnabled()) {
    return (
      <div className="mx-auto max-w-lg p-6 text-sm text-gray-700 dark:text-gray-200">
        <h1 className="mb-2 text-lg font-semibold">DocViewer disabled</h1>
        <p>
          Set <code>VITE_DOCVIEWER_ANNOTATIONS=true</code> (frontend) and{' '}
          <code>DOCVIEWER_ANNOTATIONS_ENABLED=true</code> (API), then restart both servers.
        </p>
        <Link className="mt-4 inline-block text-indigo-600 underline" to="/courses">
          Back to courses
        </Link>
      </div>
    );
  }

  if (!fileAssetId) {
    return <Navigate to="/courses" replace />;
  }

  const submissionId = params.get('submissionId') || undefined;
  const attemptRaw = params.get('attempt');
  const attempt = attemptRaw ? Number(attemptRaw) : undefined;

  return (
    <div className="mx-auto flex min-h-[80vh] max-w-6xl flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-50">
            DocViewer harness (Phase 1)
          </h1>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            PDF.js shell only — no annotations yet. Existing Eye preview is unchanged.
          </p>
        </div>
        <Link className="text-sm text-indigo-600 underline" to="/courses">
          Exit
        </Link>
      </div>
      <DocViewerApp fileAssetId={fileAssetId} submissionId={submissionId} attempt={attempt} />
    </div>
  );
};

export default DocViewerHarnessPage;
