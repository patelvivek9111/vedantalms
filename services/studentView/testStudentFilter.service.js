/**
 * Phase 4 — keep Test Student in teaching UX (People / Gradebook) but out of
 * analytics aggregates and peer-review pools.
 */
const User = require('../../models/user.model');

function isTestStudentUser(userOrDoc) {
  if (!userOrDoc) return false;
  return userOrDoc.isTestStudent === true;
}

function submissionBelongsToTestStudent(submission) {
  if (!submission) return false;
  const student = submission.student;
  if (student && typeof student === 'object') {
    return isTestStudentUser(student);
  }
  return false;
}

/**
 * Filter a list of submissions that have populated `student.isTestStudent`
 * (or skip when population missing — caller should populate when needed).
 */
function excludeTestStudentSubmissions(submissions = []) {
  return (submissions || []).filter((s) => !submissionBelongsToTestStudent(s));
}

/**
 * Resolve which of the given user ids are Test Students.
 * @returns {Promise<Set<string>>}
 */
async function loadTestStudentIdSet(userIds = []) {
  const ids = [...new Set((userIds || []).map((id) => String(id?._id || id)).filter(Boolean))];
  if (!ids.length) return new Set();
  const rows = await User.find({ _id: { $in: ids }, isTestStudent: true }).select('_id').lean();
  return new Set(rows.map((r) => String(r._id)));
}

/**
 * Drop Test Student ids from a roster id list (for averages / analytics).
 */
async function excludeTestStudentIds(userIds = []) {
  const ids = (userIds || []).map((id) => String(id?._id || id)).filter(Boolean);
  if (!ids.length) return [];
  const testIds = await loadTestStudentIdSet(ids);
  if (!testIds.size) return ids;
  return ids.filter((id) => !testIds.has(String(id)));
}

/**
 * Stable order: real students first (input order), Test Students last.
 */
async function orderIdsTestStudentsLast(userIds = []) {
  const ids = (userIds || []).map((id) => String(id?._id || id)).filter(Boolean);
  if (!ids.length) return [];
  const testIds = await loadTestStudentIdSet(ids);
  if (!testIds.size) return ids;
  const normal = [];
  const test = [];
  for (const id of ids) {
    (testIds.has(String(id)) ? test : normal).push(id);
  }
  return [...normal, ...test];
}

module.exports = {
  isTestStudentUser,
  submissionBelongsToTestStudent,
  excludeTestStudentSubmissions,
  loadTestStudentIdSet,
  excludeTestStudentIds,
  orderIdsTestStudentsLast,
};
