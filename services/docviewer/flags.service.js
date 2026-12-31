/**
 * DocViewer feature flags.
 * On unless DOCVIEWER_ANNOTATIONS_ENABLED says otherwise: the web app always shows the marking tools,
 * so a server that was never given the setting would open every PDF to an error.
 */

function parseBool(value, defaultValue = false) {
  if (value == null || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function isDocViewerAnnotationsEnabled() {
  return parseBool(process.env.DOCVIEWER_ANNOTATIONS_ENABLED, true);
}

module.exports = {
  parseBool,
  isDocViewerAnnotationsEnabled,
};
