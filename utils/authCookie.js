const AUTH_COOKIE_NAME = 'lms_auth';
const { resolveJwtExpireMs } = require('./jwtExpire');

function parseJwtExpireMs(rootAccountId) {
  return resolveJwtExpireMs(rootAccountId);
}

function useSecureAuthCookies() {
  if (process.env.AUTH_COOKIE_SECURE === 'true') return true;
  if (process.env.AUTH_COOKIE_SECURE === 'false') return false;
  const frontend = process.env.FRONTEND_URL || '';
  return frontend.startsWith('https://');
}

function authCookieOptions(rootAccountId) {
  const secure = useSecureAuthCookies();
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'strict' : 'lax',
    path: '/',
    maxAge: parseJwtExpireMs(rootAccountId),
  };
}

function setAuthCookie(res, token, rootAccountId) {
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(rootAccountId));
}

function clearAuthCookie(res) {
  const secure = useSecureAuthCookies();
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'strict' : 'lax',
    path: '/',
  });
}

// A page opened in a new tab is signed in by the cookie alone and may send "Bearer null".
// That names no token, so callers fall back to the cookie.
function bearerToken(header) {
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.split(' ')[1];
  return token && token !== 'null' && token !== 'undefined' ? token : null;
}

function extractTokenFromRequest(req) {
  const fromHeader = bearerToken(req.headers.authorization);
  if (fromHeader) return fromHeader;
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    return req.cookies[AUTH_COOKIE_NAME];
  }
  return null;
}

function extractTokenFromSocketHandshake(socket) {
  const fromAuth = socket.handshake?.auth?.token;
  if (fromAuth) return fromAuth;

  const fromHeader = bearerToken(socket.handshake?.headers?.authorization);
  if (fromHeader) return fromHeader;

  const cookieHeader = socket.handshake?.headers?.cookie;
  if (!cookieHeader) return null;

  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [name, ...rest] = part.trim().split('=');
    if (name === AUTH_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

module.exports = {
  AUTH_COOKIE_NAME,
  setAuthCookie,
  clearAuthCookie,
  extractTokenFromRequest,
  extractTokenFromSocketHandshake,
};
