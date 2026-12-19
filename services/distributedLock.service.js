const crypto = require('crypto');
const { getCacheService } = require('./cache');

const memoryLocks = new Map();

function acquireMemoryLock(lockKey, token, ttlMs) {
  const now = Date.now();
  const existing = memoryLocks.get(lockKey);
  if (existing && existing.expiresAt > now) return null;
  memoryLocks.set(lockKey, { token, expiresAt: now + ttlMs });
  return {
    key: lockKey,
    token,
    release: async () => {
      const cur = memoryLocks.get(lockKey);
      if (cur && cur.token === token) memoryLocks.delete(lockKey);
    },
  };
}

async function acquireLock(key, ttlMs = 120000) {
  const lockKey = `lock:${key}`;
  const token = crypto.randomBytes(16).toString('hex');
  const cache = getCacheService();

  if (cache.provider === 'redis' && cache.adapter.isAvailable?.()) {
    try {
      const redis = cache.adapter.getClient();
      // ioredis queues commands while connecting, and maxRetriesPerRequest is null
      // for BullMQ. A configured but unreachable Redis then never resolves SET.
      if (redis && redis.status === 'ready') {
        let timer;
        const result = await Promise.race([
          redis.set(lockKey, token, 'PX', ttlMs, 'NX'),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('redis lock timed out')), 2000);
          }),
        ]).finally(() => clearTimeout(timer));
        if (result === 'OK') {
          return {
            key: lockKey,
            token,
            release: async () => {
              try {
                const script =
                  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
                await redis.eval(script, 1, lockKey, token);
              } catch {
                /* ignore release failures on dead clients */
              }
            },
          };
        }
        return null;
      }
    } catch {
      /* Redis unavailable — fall through to in-memory lock */
    }
  }

  return acquireMemoryLock(lockKey, token, ttlMs);
}

async function withLock(key, fn, ttlMs = 120000) {
  const lock = await acquireLock(key, ttlMs);
  if (!lock) {
    const err = new Error('Resource is locked; retry later');
    err.statusCode = 409;
    err.code = 'LOCK_NOT_ACQUIRED';
    throw err;
  }
  try {
    return await fn();
  } finally {
    await lock.release();
  }
}

module.exports = { acquireLock, withLock };
