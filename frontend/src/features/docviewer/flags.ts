/**
 * Frontend DocViewer flag. On unless it is switched off, the same rule as the API
 * (services/docviewer/flags.service.js), so the two cannot disagree when neither is set.
 */
export function isDocViewerAnnotationsEnabled(): boolean {
  const raw = String(import.meta.env.VITE_DOCVIEWER_ANNOTATIONS ?? '').trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(raw);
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
