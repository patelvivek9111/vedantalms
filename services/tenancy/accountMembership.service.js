const Account = require('../../models/account.model');
const AccountUser = require('../../models/accountUser.model');
const Pseudonym = require('../../models/pseudonym.model');
const AuthenticationProvider = require('../../models/authenticationProvider.model');

/**
 * Ensure Canvas-style membership + login identity for a user in a root account.
 */
function loginIdConflict() {
  const err = new Error('Login id already belongs to another user in this institution');
  err.code = 'LOGIN_ID_CONFLICT';
  err.statusCode = 409;
  return err;
}

/**
 * Hand a login id (Pseudonym) whose user no longer exists to the user who now owns that email.
 *
 * Safe by construction:
 * - only within the same school (root account) the login id belongs to;
 * - only to a user whose own email is that login id, and who belongs to that school (or no school yet);
 * - only when the current owner's user record is truly gone; an existing user's login id is never moved;
 * - the move is a single conditional update on the old owner, so concurrent requests cannot both win.
 * Returns the login id document now owned by `user`, or throws LOGIN_ID_CONFLICT (409).
 */
async function reassignOrphanedLoginId({ pseudonym, user, rootAccountId, provider = null }) {
  const User = require('../../models/user.model');
  const rid = String(rootAccountId);
  const uniqueId = String(user?.email || '').toLowerCase().trim();

  if (!pseudonym || !user?._id) throw loginIdConflict();
  if (String(pseudonym.userId) === String(user._id)) return pseudonym;
  if (String(pseudonym.rootAccountId) !== rid) throw loginIdConflict();
  if (!uniqueId || pseudonym.uniqueId !== uniqueId) throw loginIdConflict();
  if (user.rootAccountId && String(user.rootAccountId) !== rid) throw loginIdConflict();

  // The new owner must really exist and still hold this email.
  const claimant = await User.findById(user._id).select('email rootAccountId').lean();
  if (!claimant || String(claimant.email || '').toLowerCase().trim() !== uniqueId) throw loginIdConflict();
  if (claimant.rootAccountId && String(claimant.rootAccountId) !== rid) throw loginIdConflict();

  const previousOwnerId = pseudonym.userId;
  const previousOwner = await User.exists({ _id: previousOwnerId });
  if (previousOwner) throw loginIdConflict();

  const update = { userId: user._id, workflowState: 'active' };
  if (provider?._id) update.authenticationProviderId = provider._id;
  const moved = await Pseudonym.findOneAndUpdate(
    { _id: pseudonym._id, userId: previousOwnerId, rootAccountId: pseudonym.rootAccountId, uniqueId },
    { $set: update },
    { returnDocument: 'after' }
  );
  if (moved) {
    console.warn('[auth] reassigned orphaned login id', {
      pseudonymId: String(moved._id),
      rootAccountId: rid,
      fromUserId: String(previousOwnerId),
      toUserId: String(user._id),
    });
    return moved;
  }

  // Lost a race: someone else changed it first. Fine only if it is now ours.
  const current = await Pseudonym.findById(pseudonym._id);
  if (current && String(current.userId) === String(user._id)) return current;
  throw loginIdConflict();
}

async function ensureAccountMembership({
  user,
  rootAccountId,
  accountId,
  role,
}) {
  if (!user?._id || !rootAccountId) {
    throw new Error('user and rootAccountId are required');
  }

  const rid = rootAccountId;
  const aid = accountId || rootAccountId;
  const primaryRole = role || user.role || 'student';

  const provider = await AuthenticationProvider.ensurePasswordProvider(rid);

  let membership = await AccountUser.findOne({ userId: user._id, accountId: aid });
  if (!membership) {
    try {
      membership = await AccountUser.create({
        userId: user._id,
        accountId: aid,
        rootAccountId: rid,
        roles: [primaryRole],
        workflowState: 'active',
      });
    } catch (err) {
      // Concurrent first logins: the unique (userId, accountId) index lets only one create win.
      if (err?.code !== 11000) throw err;
      membership = await AccountUser.findOne({ userId: user._id, accountId: aid });
    }
  } else if (membership.workflowState !== 'active') {
    membership.workflowState = 'active';
    if (!membership.roles.includes(primaryRole)) {
      membership.roles = [...new Set([primaryRole, ...membership.roles])];
    }
    await membership.save();
  } else if (primaryRole && !membership.roles.includes(primaryRole)) {
    membership.roles = [...new Set([primaryRole, ...membership.roles])];
    await membership.save();
  }

  const uniqueId = String(user.email || '').toLowerCase().trim();
  if (uniqueId) {
    let pseudo = await Pseudonym.findOne({ rootAccountId: rid, uniqueId });
    if (!pseudo) {
      try {
        await Pseudonym.create({
          userId: user._id,
          rootAccountId: rid,
          uniqueId,
          workflowState: 'active',
          authenticationProviderId: provider._id,
        });
      } catch (err) {
        // Another request created it first (unique rootAccountId + uniqueId). Re-read and fall through.
        if (err?.code !== 11000) throw err;
        pseudo = await Pseudonym.findOne({ rootAccountId: rid, uniqueId });
      }
    }
    if (pseudo && String(pseudo.userId) !== String(user._id)) {
      pseudo = await reassignOrphanedLoginId({ pseudonym: pseudo, user, rootAccountId: rid, provider });
    }
    if (pseudo && pseudo.workflowState !== 'active') {
      pseudo.workflowState = 'active';
      await pseudo.save();
    }
  }

  if (!user.rootAccountId || String(user.rootAccountId) !== String(rid)) {
    user.rootAccountId = rid;
    user.accountId = aid;
    await user.save();
  }

  return membership;
}

/** After an email change: stops the old address from signing this person in. Other people's are never touched. */
async function retireLoginId({ userId, rootAccountId, uniqueId }) {
  await Pseudonym.deleteOne({ userId, rootAccountId, uniqueId: String(uniqueId || '').toLowerCase().trim() });
}

async function listAncestorAccountIds(accountId) {
  const ids = [];
  let current = await Account.findById(accountId).select('parentAccountId rootAccountId').lean();
  let guard = 0;
  while (current && guard < 32) {
    ids.push(current._id);
    if (!current.parentAccountId) break;
    current = await Account.findById(current.parentAccountId).select('parentAccountId rootAccountId').lean();
    guard += 1;
  }
  return ids;
}

async function userHasRoleInAccountTree(userId, accountId, roles) {
  const wanted = new Set((Array.isArray(roles) ? roles : [roles]).filter(Boolean));
  if (!wanted.size) return false;
  const ancestors = await listAncestorAccountIds(accountId);
  const memberships = await AccountUser.find({
    userId,
    accountId: { $in: ancestors },
    workflowState: 'active',
  })
    .select('roles')
    .lean();
  return memberships.some((m) => (m.roles || []).some((r) => wanted.has(r)));
}

async function findUserByLoginId(rootAccountId, uniqueId) {
  const id = String(uniqueId || '').toLowerCase().trim();
  if (!rootAccountId || !id) return null;

  const pseudo = await Pseudonym.findOne({
    rootAccountId,
    uniqueId: id,
    workflowState: 'active',
  }).lean();

  if (pseudo) {
    const User = require('../../models/user.model');
    return User.findById(pseudo.userId).select('+password');
  }

  return null;
}

module.exports = {
  ensureAccountMembership,
  retireLoginId,
  reassignOrphanedLoginId,
  listAncestorAccountIds,
  userHasRoleInAccountTree,
  findUserByLoginId,
};
