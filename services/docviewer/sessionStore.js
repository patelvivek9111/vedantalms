/**
 * Shared DocViewer session store — Redis when REDIS_URL is set, else process-local Map.
 * Required for multi-instance / high-concurrency DocViewer.
 */
const { getJson, setJson, delJson, getRedisClient } = require('../../utils/cache');

const REDIS_PREFIX = 'docviewer:session:';
const SESSION_TTL_SECONDS = 60 * 60; // 1 hour
/** @type {Map<string, object>} */
const localSessions = new Map();

function buildKey(sessionId) {
  return `${REDIS_PREFIX}${String(sessionId)}`;
}

function purgeLocalExpired() {
  const now = Date.now();
  for (const [id, session] of localSessions.entries()) {
    if (!session || Number(session.expiresAt) <= now) localSessions.delete(id);
  }
}

async function setSession(sessionId, value) {
  const ttlMs = Math.max(1000, Number(value?.expiresAt) - Date.now() || SESSION_TTL_SECONDS * 1000);
  const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000));
  const client = getRedisClient();
  if (client) {
    try {
      await setJson(buildKey(sessionId), value, ttlSec);
      // Also keep a local copy for same-process fast path under Redis blips.
      localSessions.set(String(sessionId), value);
      return;
    } catch {
      /* fall through */
    }
  }
  localSessions.set(String(sessionId), value);
}

async function getSession(sessionId) {
  const id = String(sessionId);
  const client = getRedisClient();
  if (client) {
    try {
      const fromRedis = await getJson(buildKey(id));
      if (fromRedis) {
        if (Number(fromRedis.expiresAt) <= Date.now()) {
          await delJson(buildKey(id));
          localSessions.delete(id);
          return null;
        }
        localSessions.set(id, fromRedis);
        return fromRedis;
      }
    } catch {
      /* fall through */
    }
  }
  purgeLocalExpired();
  const local = localSessions.get(id) || null;
  if (local && Number(local.expiresAt) <= Date.now()) {
    localSessions.delete(id);
    return null;
  }
  return local;
}

async function deleteSession(sessionId) {
  const id = String(sessionId);
  await delJson(buildKey(id));
  localSessions.delete(id);
}

function _resetSessionsForTests() {
  localSessions.clear();
}

module.exports = {
  SESSION_TTL_SECONDS,
  setSession,
  getSession,
  deleteSession,
  _resetSessionsForTests,
};
