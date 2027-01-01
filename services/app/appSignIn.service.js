const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../../models/user.model');
const { resolveJwtSecret } = require('../../utils/jwtSecret');

/**
 * A school's session time is meant for shared computers and is often half an hour. A phone is one person's own and
 * has its own lock, so the app stays signed in until it goes unused this long. Signing out everywhere, a new
 * password and a closed account end it at once, as they do in a browser.
 */
const APP_SESSION = '30d';
/** A browser's sign-in can become an app's only right after the password was typed. */
const FRESH_SECONDS = 5 * 60;

const appToken = (user) => user.getSignedJwtToken({ app: { expiresIn: APP_SESSION } });

async function renew(userId, token) {
  const { app, iat } = jwt.decode(token) || {};
  if (!app && Date.now() / 1000 - iat > FRESH_SECONDS) {
    throw Object.assign(new Error('Please sign in again.'), { statusCode: 403 });
  }
  return appToken(await User.findById(userId));
}

/**
 * Lets the phone app finish a sign-in that happened on a school's own page. The app keeps a secret and sends
 * only its hash at the start. The code it gets back is worth nothing without that secret, so another app that
 * sees the return address can't use it.
 */
const RETURN_ADDRESS = 'mysl8te://sso';
const PURPOSE = 'app-sso';
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

const isChallenge = (value) => typeof value === 'string' && CHALLENGE.test(value);

function returnWithCode(user, challenge) {
  const code = jwt.sign({ purpose: PURPOSE, uid: String(user._id), challenge }, resolveJwtSecret(), { expiresIn: '2m' });
  return `${RETURN_ADDRESS}?code=${encodeURIComponent(code)}`;
}

const returnWithError = (message) => `${RETURN_ADDRESS}?error=${encodeURIComponent(message)}`;

async function exchange({ code, secret } = {}) {
  const refused = () => Object.assign(new Error('This sign-in has expired. Please try again.'), { statusCode: 400 });
  let claims;
  try {
    claims = jwt.verify(String(code || ''), resolveJwtSecret());
  } catch {
    throw refused();
  }
  const hash = crypto.createHash('sha256').update(String(secret || '')).digest('base64url');
  if (claims.purpose !== PURPOSE || claims.challenge !== hash) throw refused();
  const user = await User.findById(claims.uid);
  if (!user || user.accountStatus === 'suspended') throw refused();
  return appToken(user);
}

module.exports = { renew, isChallenge, returnWithCode, returnWithError, exchange };
