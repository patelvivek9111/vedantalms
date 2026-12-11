/**
 * Peer Review feature flags.
 * Default OFF — existing assignment/grading paths remain unchanged until enabled.
 */

function parseBool(value, defaultValue = false) {
  if (value == null || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function isPeerReviewsEnabled() {
  return parseBool(process.env.PEER_REVIEWS_ENABLED, true);
}

module.exports = {
  parseBool,
  isPeerReviewsEnabled,
};
