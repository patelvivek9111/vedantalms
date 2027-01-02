const mongoose = require('mongoose');
const { getTenantRootAccountId, getTenantContext } = require('../../utils/tenantContext');

/**
 * Canvas-style tenancy fields + save-time defaults from AsyncLocalStorage.
 *
 * Query scoping: inside a signed-in request (the context `protect` sets, marked
 * `authenticated`), reads, updates and deletes are limited to the request's
 * school, so a user of one school cannot load or change another school's
 * documents by id. Documents with no rootAccountId (legacy rows) stay visible.
 * Nothing changes for jobs, migrations, scripts, sign-in or platform admins,
 * because they run without an authenticated tenant context.
 *
 * TENANT_QUERY_SCOPE=off turns query scoping off (default: on).
 * A single query can opt out with .setOptions({ skipTenantScope: true }).
 */
const SCOPED_QUERY_OPS = [
  'find',
  'findOne',
  'countDocuments',
  'distinct',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
];
const LEADING_STAGES = new Set(['$geoNear', '$search', '$searchMeta', '$vectorSearch']);

function scopingEnabled() {
  return String(process.env.TENANT_QUERY_SCOPE || 'on').trim().toLowerCase() !== 'off';
}

/** The school to scope to, or null when this query must not be scoped. */
function scopeRootAccountId() {
  if (!scopingEnabled()) return null;
  const ctx = getTenantContext();
  if (!ctx || !ctx.authenticated || ctx.isPlatformAdmin || !ctx.rootAccountId) return null;
  return ctx.rootAccountId;
}

function tenantClause(rootAccountId) {
  const id = mongoose.Types.ObjectId.isValid(String(rootAccountId))
    ? new mongoose.Types.ObjectId(String(rootAccountId))
    : rootAccountId;
  // `null` also matches documents where the field is missing (legacy rows).
  return { $or: [{ rootAccountId: id }, { rootAccountId: null }] };
}
/** True for a query that can only answer "nothing", such as { _id: { $in: [] } }. */
function matchesNothing(filter) {
  return Object.values(filter || {}).some(
    (value) =>
      value !== null &&
      typeof value === 'object' &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Array.isArray(value.$in) &&
      value.$in.length === 0
  );
}

function tenantScopePlugin(schema, options = {}) {
  const { optionalOnRead = true, skipDefaultIndexes = false } = options;

  if (!schema.path('rootAccountId')) {
    schema.add({
      rootAccountId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Account',
        required: false,
      },
    });
  }

  if (!schema.path('accountId')) {
    schema.add({
      accountId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Account',
        required: false,
      },
    });
  }

  schema.pre('validate', function () {
    const ctx = getTenantContext();
    const fromCtx = ctx?.rootAccountId || getTenantRootAccountId();
    if (!this.rootAccountId && fromCtx) {
      this.rootAccountId = fromCtx;
    }
    if (!this.accountId) {
      this.accountId = ctx?.accountId || this.rootAccountId || fromCtx || undefined;
    }
    if (!optionalOnRead && !this.rootAccountId) {
      throw new Error('rootAccountId is required');
    }
    return;
  });

  // Looking up an empty list of ids has a known answer, so it does not need a trip to the database.
  schema.pre(['find', 'countDocuments'], function () {
    // A cursor is read row by row and never runs exec(); leave it alone.
    if (!(this._execCount > 0) || !matchesNothing(this.getFilter())) return;
    throw mongoose.skipMiddlewareFunction(this.op === 'countDocuments' ? 0 : []);
  });

  schema.pre(SCOPED_QUERY_OPS, function () {
    if (this.getOptions && this.getOptions().skipTenantScope) return;
    const rootAccountId = scopeRootAccountId();
    if (!rootAccountId) return;
    this.and([tenantClause(rootAccountId)]);
  });

  schema.pre('aggregate', function () {
    if (this.options && this.options.skipTenantScope) return;
    const rootAccountId = scopeRootAccountId();
    if (!rootAccountId) return;
    const pipeline = this.pipeline();
    let at = 0;
    while (at < pipeline.length && LEADING_STAGES.has(Object.keys(pipeline[at])[0])) at += 1;
    pipeline.splice(at, 0, { $match: tenantClause(rootAccountId) });
  });

  if (!skipDefaultIndexes) {
    schema.index({ rootAccountId: 1 });
    schema.index({ accountId: 1 });
  }
}

module.exports = { tenantScopePlugin, scopeRootAccountId, tenantClause };
