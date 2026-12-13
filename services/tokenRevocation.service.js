const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const RevokedToken = require('../models/revokedToken.model');
const { resolveJwtSecret } = require('../utils/jwtSecret');

// Upper bound for tokens that somehow carry no exp claim (all tokens issued by this app do).
const FALLBACK_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

let socketServer = null;

/** server.js registers the Socket.IO server so a sign-out can also close that session's live sockets. */
function registerSocketServer(io) {
  socketServer = io;
}

async function disconnectSockets({ tokenHash = null, userId = null } = {}) {
  if (!socketServer || (!tokenHash && !userId)) return 0;
  let closed = 0;
  let namespaces = [];
  try {
    // Socket.IO keeps its namespaces in a Map; fall back to the default one if that ever changes.
    namespaces = socketServer._nsps instanceof Map ? [...socketServer._nsps.values()] : [socketServer.of('/')];
  } catch {
    return 0;
  }
  for (const nsp of namespaces) {
    try {
      const sockets = await nsp.fetchSockets();
      for (const s of sockets) {
        const matches =
          (tokenHash && s.data?.tokenHash === tokenHash) ||
          (userId && String(s.data?.userId || '') === String(userId));
        if (matches) {
          // Close only this namespace's socket: the underlying connection may carry another session's sockets.
          s.disconnect();
          closed += 1;
        }
      }
    } catch {
      // Best effort: the socket's next reconnect is refused by socket auth anyway.
    }
  }
  return closed;
}

/**
 * Record a token as signed out.
 * The token's signature and expiry are verified first: an invalid, forged or already-expired token is not recorded
 * (it can't be used anyway), which also stops anyone filling the list with junk.
 * Returns { revoked: boolean, reason?: string, userId?: string }. Throws if the database write fails.
 */
async function revokeToken(token, { reason = 'logout' } = {}) {
  if (!token) return { revoked: false, reason: 'no_token' };
  let decoded;
  try {
    decoded = jwt.verify(token, resolveJwtSecret());
  } catch {
    return { revoked: false, reason: 'invalid_or_expired' };
  }
  const tokenHash = hashToken(token);
  const expiresAt = decoded.exp ? new Date(decoded.exp * 1000) : new Date(Date.now() + FALLBACK_TTL_MS);
  await RevokedToken.updateOne(
    { tokenHash },
    { $setOnInsert: { tokenHash, userId: decoded.id || null, reason, expiresAt } },
    { upsert: true }
  );
  await disconnectSockets({ tokenHash });
  return { revoked: true, userId: decoded.id ? String(decoded.id) : null };
}

/**
 * True when the token was signed out. Throws when the lookup can't be made (database unavailable),
 * so every caller fails closed instead of treating the token as valid.
 */
async function isTokenRevoked(token) {
  if (!token) return false;
  const hit = await RevokedToken.exists({ tokenHash: hashToken(token) });
  return Boolean(hit);
}

module.exports = {
  hashToken,
  revokeToken,
  isTokenRevoked,
  registerSocketServer,
  disconnectSockets,
};
