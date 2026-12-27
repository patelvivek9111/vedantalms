const mongoose = require('mongoose');
const { DEFAULT_GRADING_POLICY } = require('../shared/grading/policyDefaults.cjs');
const { tenantScopePlugin } = require('./plugins/tenantScope.plugin');

const institutionGradingPolicySchema = new mongoose.Schema(
  {
    /** Legacy singleton key; new docs use account:<rootAccountId>. */
    key: { type: String, default: 'default', index: true },
    version: { type: Number, default: 1 },
    policy: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ ...DEFAULT_GRADING_POLICY }),
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

institutionGradingPolicySchema.plugin(tenantScopePlugin, { skipDefaultIndexes: true });

institutionGradingPolicySchema.index(
  { rootAccountId: 1 },
  { unique: true, partialFilterExpression: { rootAccountId: { $type: 'objectId' } } }
);

/**
 * Race-safe ensure for one policy doc per root account (unique rootAccountId index).
 * Concurrent resolveTenant / getPolicy callers must not 500 on E11000.
 */
institutionGradingPolicySchema.statics.ensureForRootAccount = async function (rootAccountId) {
  const id = rootAccountId;
  if (!id) {
    throw new Error('rootAccountId is required');
  }

  let doc = await this.findOne({ rootAccountId: id });
  if (doc) return doc;

  const orphan = await this.findOne({
    $or: [{ key: 'default' }, { rootAccountId: null }, { rootAccountId: { $exists: false } }],
  });
  if (orphan && !orphan.rootAccountId) {
    try {
      orphan.rootAccountId = id;
      orphan.accountId = id;
      orphan.key = `account:${id}`;
      await orphan.save();
      return orphan;
    } catch (err) {
      if (err?.code !== 11000) throw err;
      doc = await this.findOne({ rootAccountId: id });
      if (doc) return doc;
    }
  }

  try {
    return await this.findOneAndUpdate(
      { rootAccountId: id },
      {
        $setOnInsert: {
          key: `account:${id}`,
          rootAccountId: id,
          accountId: id,
          policy: { ...DEFAULT_GRADING_POLICY },
          version: 1,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      doc = await this.findOne({ rootAccountId: id });
      if (doc) return doc;
    }
    throw err;
  }
};

/**
 * @param {import('mongoose').Types.ObjectId|string} [rootAccountId]
 */
institutionGradingPolicySchema.statics.getPolicy = async function (rootAccountId) {
  const { getTenantRootAccountId } = require('../utils/tenantContext');
  const id = rootAccountId || getTenantRootAccountId();

  if (id) {
    return this.ensureForRootAccount(id);
  }

  let doc = await this.findOne({ key: 'default' });
  if (!doc) {
    try {
      doc = await this.create({ key: 'default', policy: { ...DEFAULT_GRADING_POLICY } });
    } catch (err) {
      if (err?.code === 11000) {
        doc = await this.findOne({ key: 'default' });
      } else {
        throw err;
      }
    }
  }
  return doc;
};

module.exports = mongoose.model('InstitutionGradingPolicy', institutionGradingPolicySchema);
