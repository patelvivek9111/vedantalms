/**
 * Frontend DocViewer flag. Default OFF — no Annotate entry points until later phases.
 */
export function isDocViewerAnnotationsEnabled(): boolean {
  const raw = String(import.meta.env.VITE_DOCVIEWER_ANNOTATIONS ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

/**
 * Canvas: DocViewer annotations are not allowed for anonymous peer reviews.
 */
export function canAnnotatePeerReview(options: {
  anonymousPeerReviews?: boolean;
  isPeerReviewContext?: boolean;
}): boolean {
  if (!options.isPeerReviewContext) return true;
  if (options.anonymousPeerReviews) return false;
  return true;
}
