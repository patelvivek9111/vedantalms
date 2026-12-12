/**
 * Student View feature flag.
 * Default OFF — LMS unchanged until explicitly enabled.
 */

function parseBool(value, defaultValue = false) {
  if (value == null || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function isStudentViewEnabled() {
  return parseBool(process.env.STUDENT_VIEW_ENABLED, false);
}

module.exports = {
  parseBool,
  isStudentViewEnabled,
};
