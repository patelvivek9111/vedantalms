const IORedis = require('ioredis');

let connection = null;
let unavailable = false;
let probePromise = null;
let lastErrorLogAt = 0;

function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL) && process.env.DISABLE_JOB_QUEUE !== 'true' && !unavailable;
}

function isConnectionRefused(err) {
  const code = err?.code || '';
  const message = err?.message || String(err || '');
  return code === 'ECONNREFUSED' || code === 'ENOTFOUND' || message.includes('ECONNREFUSED') || message.includes('ENOTFOUND');
}

function markRedisUnavailable(err) {
  if (!unavailable) {
    unavailable = true;
    const message = err?.message || err || 'connection failed';
    console.warn(
      `Redis is not running (${message}). Background queues are off and jobs run in the API process. Start Redis, then restart the API.`
    );
  }
  if (connection) {
    const current = connection;
    connection = null;
    current.removeAllListeners('error');
    current.disconnect();
  }
}

function getBullmqConnection() {
  if (!isRedisConfigured()) return null;
  if (connection) return connection;
  // Do NOT set commandTimeout: BullMQ workers use blocking commands (BZPOPMIN / XREAD BLOCK)
  // that intentionally wait for jobs; a short timeout spam-logs "Command timed out".
  connection = new IORedis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: parseInt(process.env.REDIS_CONNECT_TIMEOUT_MS || '3000', 10),
    retryStrategy(times) {
      // Tests and a refused local Redis must not reconnect forever. A live
      // production Redis still reconnects after a dropped socket.
      if (unavailable || process.env.NODE_ENV === 'test') return null;
      return Math.min(times * 200, 2000);
    },
  });
  connection.on('error', (err) => {
    if (isConnectionRefused(err) && process.env.NODE_ENV !== 'production') {
      markRedisUnavailable(err);
      return;
    }
    const now = Date.now();
    if (now - lastErrorLogAt < 30000) return;
    lastErrorLogAt = now;
    console.error('bullmq redis connection error', err?.message || err);
  });
  return connection;
}

/**
 * Local and test runs often set REDIS_URL without a Redis server. Confirm the
 * port accepts a connection before starting BullMQ workers, which otherwise
 * reconnect forever and log ECONNREFUSED on every attempt.
 * Production keeps the reconnecting client so a short Redis outage can recover.
 */
function ensureBullmqRedis() {
  if (!process.env.REDIS_URL || process.env.DISABLE_JOB_QUEUE === 'true') return Promise.resolve(false);
  if (unavailable) return Promise.resolve(false);
  if (process.env.NODE_ENV === 'production') return Promise.resolve(true);
  if (probePromise) return probePromise;

  probePromise = (async () => {
    const client = new IORedis(process.env.REDIS_URL, {
      lazyConnect: true,
      connectTimeout: parseInt(process.env.REDIS_CONNECT_TIMEOUT_MS || '1000', 10),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      enableReadyCheck: false,
      retryStrategy: () => null,
    });
    let failure = null;
    client.on('error', (err) => {
      if (!failure) failure = err;
    });
    try {
      await client.connect();
      const pong = await client.ping();
      await client.quit();
      return pong === 'PONG';
    } catch (err) {
      try {
        client.disconnect();
      } catch {
        /* probe client is already closed */
      }
      markRedisUnavailable(failure || err);
      return false;
    }
  })();

  return probePromise;
}

function closeBullmqConnection() {
  if (connection) {
    connection.disconnect();
    connection = null;
  }
}

module.exports = {
  isRedisConfigured,
  getBullmqConnection,
  ensureBullmqRedis,
  closeBullmqConnection,
};
