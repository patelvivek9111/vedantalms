const mongoose = require('mongoose');
const User = require('../../models/user.model');
const UserBlock = require('../../models/userBlock.model');

const BLOCKABLE_ROLES = ['student', 'parent'];

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });

async function listBlocks(userId) {
  const rows = await UserBlock.find({ blocker: userId })
    .sort({ createdAt: -1 })
    .populate('blocked', 'firstName lastName profilePicture')
    .lean();
  return rows.filter((row) => row.blocked).map((row) => row.blocked);
}

async function block(user, otherId) {
  if (!mongoose.isValidObjectId(otherId)) throw fail(400, 'Invalid person');
  if (String(otherId) === String(user._id)) throw fail(400, 'You cannot block yourself.');
  const other = await User.findById(otherId).select('role rootAccountId').lean();
  if (!other || String(other.rootAccountId || '') !== String(user.rootAccountId || '')) throw fail(404, 'Person not found');
  // A school must always be able to reach its students.
  if (!BLOCKABLE_ROLES.includes(other.role)) {
    throw fail(400, 'School staff cannot be blocked. You can report a message to your school instead.', 'STAFF_NOT_BLOCKABLE');
  }
  await UserBlock.updateOne({ blocker: user._id, blocked: otherId }, {}, { upsert: true });
}

async function unblock(userId, otherId) {
  if (!mongoose.isValidObjectId(otherId)) throw fail(400, 'Invalid person');
  await UserBlock.deleteOne({ blocker: userId, blocked: otherId });
}

/** Which of these people have blocked the sender, as strings. */
async function blockersOf(senderId, recipientIds) {
  const rows = await UserBlock.find({ blocked: senderId, blocker: { $in: recipientIds } }).select('blocker').lean();
  return new Set(rows.map((row) => String(row.blocker)));
}

const refusal = () => fail(403, 'You cannot send messages to this person.', 'BLOCKED');

/** A new conversation is refused when anyone in it has blocked the sender. */
async function assertNobodyBlocked(senderId, recipientIds) {
  if ((await blockersOf(senderId, recipientIds)).size) throw refusal();
}

/** A reply is refused when nobody is left to read it. Returns who should not hear about it. */
async function assertCanReply(senderId, otherIds) {
  const blockers = await blockersOf(senderId, otherIds);
  if (otherIds.length && blockers.size === otherIds.length) throw refusal();
  return blockers;
}

/** Ids whose messages this person should not be shown. */
const hiddenSenders = (userId) => UserBlock.distinct('blocked', { blocker: userId });

module.exports = { listBlocks, block, unblock, assertNobodyBlocked, assertCanReply, hiddenSenders };
