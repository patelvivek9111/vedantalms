const Account = require('../../models/account.model');
const AccountDomain = require('../../models/accountDomain.model');
const AccountBrand = require('../../models/accountBrand.model');
const { serializeBrand } = require('../../controllers/accountBrand.controller');

const DEFAULT_CODE = (process.env.DEFAULT_ROOT_ACCOUNT_CODE || 'DEFAULT').toUpperCase();

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Hosts that serve the marketing portal (Find your school), not a school login.
 * School subdomains / vanity domains still win when they are NOT in this set.
 */
function marketingHostsFromEnv() {
  const hosts = new Set();
  const add = (raw) => {
    const h = AccountDomain.normalizeHost(raw);
    if (h) hosts.add(h);
  };

  const configured = process.env.MARKETING_HOSTS;
  if (configured != null && String(configured).trim() !== '') {
    for (const part of String(configured).split(',')) add(part);
    return hosts;
  }

  // Sensible defaults: local + common public URL hosts act as the Canvas-style gateway.
  add('localhost');
  add('127.0.0.1');
  for (const key of ['FRONTEND_URL', 'APP_URL', 'PUBLIC_URL', 'RENDER_EXTERNAL_URL']) {
    const val = process.env[key];
    if (!val) continue;
    try {
      add(new URL(val.includes('://') ? val : `https://${val}`).host);
    } catch {
      add(val);
    }
  }
  return hosts;
}

function isMarketingHost(host) {
  const normalized = AccountDomain.normalizeHost(host);
  if (!normalized) return false;
  return marketingHostsFromEnv().has(normalized);
}

/** Loopback names only work on the machine running the app, never on a phone. */
function isLoopbackHost(host) {
  const normalized = AccountDomain.normalizeHost(host);
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost')
  );
}

function pickPrimaryDomain(domains) {
  if (!domains?.length) return null;
  const primary = domains.find((d) => d.isPrimary) || domains[0];
  return primary || null;
}

function publicInstitutionPayload(account, brand, domains) {
  const primary = pickPrimaryDomain(domains);
  const serialized = serializeBrand(brand || {});
  return {
    name: account.name,
    code: account.code,
    institutionMode: account.institutionMode,
    primaryHost: primary?.host || null,
    brand: {
      displayName: serialized.displayName || account.name,
      wordmark: serialized.wordmark || account.name,
      logoUrl: serialized.logoUrl || '',
      primaryColor: serialized.primaryColor,
    },
  };
}

/**
 * Canvas-style school directory search (public, minimal fields).
 */
async function searchInstitutions(query, { limit = 20 } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  const capped = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const rx = new RegExp(escapeRegex(q), 'i');

  const accounts = await Account.find({
    parentAccountId: null,
    workflowState: 'active',
    $or: [{ name: rx }, { code: rx }],
  })
    .select('name code institutionMode')
    .sort({ name: 1 })
    .limit(capped)
    .lean();

  if (!accounts.length) return [];

  const ids = accounts.map((a) => a._id);
  const [brands, domains] = await Promise.all([
    AccountBrand.find({ rootAccountId: { $in: ids } }).lean(),
    AccountDomain.find({ rootAccountId: { $in: ids } })
      .select('rootAccountId host isPrimary')
      .lean(),
  ]);

  const brandByRoot = new Map(brands.map((b) => [String(b.rootAccountId), b]));
  const domainsByRoot = new Map();
  for (const d of domains) {
    const key = String(d.rootAccountId);
    if (!domainsByRoot.has(key)) domainsByRoot.set(key, []);
    domainsByRoot.get(key).push(d);
  }

  return accounts.map((account) =>
    publicInstitutionPayload(
      account,
      brandByRoot.get(String(account._id)),
      domainsByRoot.get(String(account._id)) || []
    )
  );
}

async function getInstitutionByCode(code) {
  const normalized = String(code || '')
    .trim()
    .toUpperCase();
  if (!normalized) return null;

  const account = await Account.findOne({
    parentAccountId: null,
    code: normalized,
    workflowState: 'active',
  })
    .select('name code institutionMode')
    .lean();
  if (!account) return null;

  const [brand, domains] = await Promise.all([
    AccountBrand.getForRoot(account._id),
    AccountDomain.find({ rootAccountId: account._id }).select('host isPrimary').lean(),
  ]);

  return publicInstitutionPayload(account, brand, domains);
}

async function findRootAccountByCode(code) {
  const normalized = String(code || '')
    .trim()
    .toUpperCase();
  if (!normalized) return null;
  return Account.findOne({
    parentAccountId: null,
    code: normalized,
    workflowState: 'active',
  });
}

/**
 * Build an absolute login URL for a school when it has a dedicated host.
 * Returns null when the caller should use same-origin /login?account=CODE.
 */
function buildCrossHostLoginUrl(institution, { currentHost, protocol = 'https' } = {}) {
  const schoolHost = AccountDomain.normalizeHost(institution?.primaryHost);
  const here = AccountDomain.normalizeHost(currentHost);
  if (!schoolHost || !here || schoolHost === here) return null;
  // A school left on localhost must stay on the public site. Sending the phone
  // to http://localhost opens the phone itself, so the school cannot be selected.
  if (isLoopbackHost(schoolHost) && !isLoopbackHost(here)) return null;

  const isLocal = schoolHost === 'localhost' || schoolHost.endsWith('.localhost');
  const scheme = isLocal ? 'http' : protocol === 'http' ? 'http' : 'https';
  const code = encodeURIComponent(institution.code);
  return `${scheme}://${schoolHost}/login?account=${code}`;
}

module.exports = {
  DEFAULT_CODE,
  marketingHostsFromEnv,
  isMarketingHost,
  isLoopbackHost,
  searchInstitutions,
  getInstitutionByCode,
  findRootAccountByCode,
  buildCrossHostLoginUrl,
  publicInstitutionPayload,
};
