const mongoose = require('mongoose');

/** Ensure User model is registered before lookups (avoids MissingSchemaError on cold requires). */
function getUserModel() {
  if (mongoose.models.User) return mongoose.models.User;
  return require('../../models/user.model');
}

function asId(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return String(value._id);
  return String(value);
}

/**
 * Batch-resolve user display fields for many IDs.
 * Returns a Map<string, { _id, firstName, lastName, email }>.
 */
async function resolveUsersByIds(ids = []) {
  const User = getUserModel();
  const unique = [...new Set((ids || []).map(asId).filter(Boolean))];
  const map = new Map();
  if (!unique.length) return map;

  const objectIds = unique.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const users = await User.find({ _id: { $in: objectIds } })
    .select('firstName lastName email isTestStudent')
    .lean();

  for (const u of users) {
    map.set(String(u._id), {
      _id: String(u._id),
      firstName: u.firstName || '',
      lastName: u.lastName || '',
      email: u.email || '',
      isTestStudent: u.isTestStudent === true,
    });
  }

  // Explicit placeholders for missing accounts (deleted users, bad refs)
  for (const id of unique) {
    if (!map.has(id)) {
      map.set(id, {
        _id: id,
        firstName: 'Former',
        lastName: 'Student',
        email: '',
        missing: true,
      });
    }
  }

  return map;
}

function toPublicUser(user) {
  if (!user) return null;
  return {
    _id: String(user._id),
    firstName: user.firstName || '',
    lastName: user.lastName || '',
    email: user.email || '',
    ...(user.isTestStudent ? { isTestStudent: true } : {}),
  };
}

module.exports = {
  getUserModel,
  asId,
  resolveUsersByIds,
  toPublicUser,
};
