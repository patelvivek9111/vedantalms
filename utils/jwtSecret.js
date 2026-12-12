const DEFAULT_DEV_JWT_SECRET = 'your-super-secret-jwt-key-123';

/** Env vars set by hosting platforms; their presence means this is not a developer laptop. */
const HOSTED_PLATFORM_ENV_VARS = ['RENDER', 'RAILWAY_ENVIRONMENT', 'FLY_APP_NAME', 'K_SERVICE', 'DYNO'];

function isLocalDevelopmentEnv() {
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv && nodeEnv !== 'development' && nodeEnv !== 'test') return false;
  return !HOSTED_PLATFORM_ENV_VARS.some((name) => Boolean(process.env[name]));
}

let warnedFallback = false;

/**
 * JWT signing/verification secret.
 * Fails closed: the built-in development secret is only used on a local machine
 * (NODE_ENV unset, "development" or "test", and no hosting-platform env vars).
 * Production, staging and any hosted deploy must set a real JWT_SECRET.
 */
function resolveJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret !== DEFAULT_DEV_JWT_SECRET) return secret;

  if (!isLocalDevelopmentEnv()) {
    throw new Error(
      `JWT_SECRET must be set to a strong secret (NODE_ENV=${process.env.NODE_ENV || 'unset'}; ` +
        'the development fallback is only allowed for local development and tests)'
    );
  }

  if (!warnedFallback && process.env.NODE_ENV !== 'test') {
    warnedFallback = true;
    console.warn('[jwtSecret] JWT_SECRET is not set: using the insecure local development secret.');
  }
  return DEFAULT_DEV_JWT_SECRET;
}

module.exports = {
  DEFAULT_DEV_JWT_SECRET,
  resolveJwtSecret,
  isLocalDevelopmentEnv,
};
