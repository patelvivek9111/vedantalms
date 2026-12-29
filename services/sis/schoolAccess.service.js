/**
 * What a student's login can reach once they leave the school. Leaving turns the login off and
 * takes them off their courses; coming back (a cancelled transfer certificate, or a record set
 * to enrolled again) returns exactly what leaving took away.
 */
const Course = require('../../models/course.model');
const Enrollment = require('../../models/enrollment.model');
const Certificate = require('../../models/sis/certificate.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const User = require('../../models/user.model');

/** Written on each enrollment that ended because the student left, so it can be found again. */
const LEFT_REASON = 'Left the school';
/** Record statuses that mean the student has gone. Passing out counts only once the transfer certificate is issued. */
const GONE = ['transferred', 'withdrawn'];

/** Courses this student was on when they left, and has not been back on since. Transcripts still list them. */
async function coursesLeft(userId) {
  const rows = await Enrollment.find({ studentId: userId, status: 'withdrawn', 'statusHistory.reason': LEFT_REASON })
    .select('lmsCourseId statusHistory')
    .lean();
  return rows.filter((r) => r.statusHistory.at(-1).reason === LEFT_REASON).map((r) => r.lmsCourseId);
}

/**
 * Students who left but whose login still works. They left before leaving did this by itself.
 * One school, or every school when no tenantId is given.
 */
async function leftWithAccess(tenantId = null) {
  const skip = { skipTenantScope: true };
  const school = tenantId ? { rootAccountId: tenantId } : {};
  const withTc = await Certificate.distinct('studentId', { ...school, type: 'tc', status: 'issued', duplicateOf: null }).setOptions(skip);
  const records = await StudentRecord.find({ ...school, userId: { $ne: null }, $or: [{ status: { $in: GONE } }, { status: 'alumni', _id: { $in: withTc } }] })
    .setOptions(skip)
    .select('userId rootAccountId admissionNumber status')
    .lean();
  const open = await User.find({ ...school, _id: { $in: records.map((r) => r.userId) }, role: 'student', accountStatus: { $ne: 'suspended' } })
    .setOptions(skip)
    .distinct('_id');
  const ids = new Set(open.map(String));
  return records.filter((r) => ids.has(String(r.userId)));
}

async function endAccess({ tenantId, userId, actorId }) {
  if (!userId) return;
  const user = await User.findOne({ _id: userId, rootAccountId: tenantId, role: 'student' });
  if (!user) return;
  // The login goes first: it is the part that matters if anything after it fails.
  if (user.accountStatus !== 'suspended') {
    user.accountStatus = 'suspended';
    user.suspendedReason = 'left_school';
    await user.invalidateSessions();
  }
  const { deactivateEnrollment } = require('../registrar/enrollmentWrite.service');
  const courses = await Course.find({ rootAccountId: tenantId, students: userId, operationalStatus: { $ne: 'archived' } });
  for (const course of courses) {
    await deactivateEnrollment({ course, studentId: userId, actorId, status: 'withdrawn', reason: LEFT_REASON });
  }
  const { leaveWaitlist } = require('../courseJoin.service');
  for (const { _id } of await Course.find({ rootAccountId: tenantId, 'waitlist.student': userId }).select('_id').lean()) {
    await leaveWaitlist(_id, userId);
  }
  await Course.updateMany(
    { rootAccountId: tenantId, enrollmentRequests: { $elemMatch: { student: userId, status: 'pending' } } },
    { $pull: { enrollmentRequests: { student: userId, status: 'pending' } } }
  );
}

/** A login an administrator suspended for another reason stays suspended. */
async function restoreAccess({ tenantId, userId, actorId }) {
  if (!userId) return;
  const user = await User.findOne({ _id: userId, rootAccountId: tenantId, suspendedReason: 'left_school' });
  if (user) {
    user.accountStatus = 'active';
    user.suspendedReason = '';
    await user.save();
  }
  const { activateEnrollment } = require('../registrar/enrollmentWrite.service');
  const courses = await Course.find({ _id: { $in: await coursesLeft(userId) }, rootAccountId: tenantId, operationalStatus: { $ne: 'archived' } });
  for (const course of courses) await activateEnrollment({ course, studentId: userId, actorId, source: 'registrar' });
}

module.exports = { GONE, LEFT_REASON, coursesLeft, leftWithAccess, endAccess, restoreAccess };
