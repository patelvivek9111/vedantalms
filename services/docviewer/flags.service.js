/**
 * DocViewer feature flags.
 * Default OFF — existing preview/grading paths must remain unchanged.
 */

function parseBool(value, defaultValue = false) {
  if (value == null || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function isDocViewerAnnotationsEnabled() {
  return parseBool(process.env.DOCVIEWER_ANNOTATIONS_ENABLED, false);
}

module.exports = {
  parseBool,
  isDocViewerAnnotationsEnabled,
};
