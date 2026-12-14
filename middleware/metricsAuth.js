const { permissionRole } = require('../utils/roles');
const { extractTokenFromRequest } = require('../utils/authCookie');
const jwt = require('jsonwebtoken');

const METRICS_ROLES = new Set(['admin', 'platform_admin']);

/**
 * Protect /metrics, /health/ops, and /health/dependencies in production. Accepts METRICS_TOKEN bearer or admin JWT.
 * A JWT is checked against the database (user exists, not suspended, session not revoked, role still admin),
 * so a signed-out or demoted admin's old token no longer opens these endpoints.
 */
async function metricsAuth(req, res, next) {
  if (process.env.NODE_ENV !== 'production') {
    return next();
  }

  const metricsToken = process.env.METRICS_TOKEN;
  const authHeader = req.headers.authorization || '';
  if (metricsToken && authHeader === `Bearer ${metricsToken}`) {
    return next();
  }

  const token = extractTokenFromRequest(req);
  if (!token) {
    return res.status(401).send('Unauthorized');
  }

  let allowed = false;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { isTokenRevoked } = require('../services/tokenRevocation.service');
    if (decoded && decoded.id && !decoded.studentView && !decoded.impersonatorId && !(await isTokenRevoked(token))) {
      const User = require('../models/user.model');
      const user = await User.findById(decoded.id).select('role accountStatus tokenVersion').lean();
      allowed =
        Boolean(user) &&
        user.accountStatus !== 'suspended' &&
        (decoded.tv ?? 0) === (user.tokenVersion || 0) &&
        METRICS_ROLES.has(permissionRole(user));
    }
  } catch {
    allowed = false;
  }

  if (!allowed) {
    return res.status(401).send('Unauthorized');
  }
  return next();
}

module.exports = { metricsAuth };
