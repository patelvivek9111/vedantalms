const { permissionRole } = require('../utils/roles');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const { extractTokenFromRequest } = require('../utils/authCookie');
const { getSecurityPolicy } = require('../services/securityPolicy.service');

const ALLOWED_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/logout-all',
  // The sign-in page asks which school it is for.
  '/api/tenant/current',
  '/api/admin/security/config',
  '/api/admin/security/posture',
]);

function isAllowedPublicPath(req) {
  if (req.method === 'OPTIONS') return true;
  // Mounted under /api, so req.path has lost that part. Without the full path nobody could
  // sign in, not even the admin who has to switch maintenance off again.
  const path = `${req.baseUrl || ''}${req.path}`;
  if (ALLOWED_PATHS.has(path)) return true;
  return path.startsWith('/api/admin/security/');
}

async function resolveRequestUser(req) {
  if (req.user) return req.user;
  const token = extractTokenFromRequest(req);
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // A signed-out token, or a failed check, means no admin bypass (the catch returns null).
    const { isTokenRevoked } = require('../services/tokenRevocation.service');
    if (await isTokenRevoked(token)) return null;
    const user = await User.findById(decoded.id).select('role accountStatus tokenVersion');
    if (!user || user.accountStatus === 'suspended') return null;
    const tokenVersion = decoded.tv ?? 0;
    if (tokenVersion !== (user.tokenVersion || 0)) return null;
    return user;
  } catch {
    return null;
  }
}

module.exports = async function maintenanceMode(req, res, next) {
  const policy = getSecurityPolicy();
  if (!policy.maintenanceMode) return next();

  if (isAllowedPublicPath(req)) {
    return next();
  }

  const user = await resolveRequestUser(req);
  if (permissionRole(user) === 'admin' || permissionRole(user) === 'platform_admin') {
    req.user = req.user || user;
    return next();
  }

  return res.status(503).json({
    success: false,
    message: 'The system is under maintenance. Please try again later.',
  });
};
