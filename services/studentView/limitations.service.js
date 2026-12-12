/**
 * Documented Student View v1 limitations (Phase 6 / CAP-009).
 * Test Student is not a full student for Inbox, groups, or peer-review workflows.
 */

const FEATURE_MESSAGES = {
  inbox:
    'Inbox messaging is not available for Test Student in Student View. Leave Student View to use Inbox as yourself.',
  groups:
    'Groups are not available for Test Student in Student View. Test Students cannot join or be added to groups.',
  peer_reviews:
    'Peer reviews are not available for Test Student in Student View. Use real student enrollments for peer workflows.',
};

function isActingAsTestStudent(reqOrUser) {
  if (!reqOrUser) return false;
  if (reqOrUser.isStudentView === true) return true;
  if (reqOrUser.isTestStudent === true) return true;
  if (reqOrUser.user?.isTestStudent === true) return true;
  return false;
}

function limitationError(feature) {
  const message = FEATURE_MESSAGES[feature] || 'This action is not available in Student View';
  const err = new Error(message);
  err.statusCode = 403;
  err.code = 'STUDENT_VIEW_LIMITATION';
  err.feature = feature;
  return err;
}

/**
 * Throw 403 when the actor is Test Student / Student View for a blocked feature.
 */
function assertNotTestStudentLimitation(req, feature) {
  if (!isActingAsTestStudent(req)) return;
  throw limitationError(feature);
}

function limitationJson(feature) {
  const err = limitationError(feature);
  return {
    success: false,
    code: err.code,
    feature,
    message: err.message,
  };
}

module.exports = {
  FEATURE_MESSAGES,
  isActingAsTestStudent,
  limitationError,
  assertNotTestStudentLimitation,
  limitationJson,
};
