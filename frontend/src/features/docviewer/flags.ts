/**
 * Frontend DocViewer flag. Default OFF — no Annotate entry points until later phases.
 */
export function isDocViewerAnnotationsEnabled(): boolean {
  const raw = String(import.meta.env.VITE_DOCVIEWER_ANNOTATIONS ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}
