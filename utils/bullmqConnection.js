const IORedis = require('ioredis');

let connection = null;

function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL) && process.env.DISABLE_JOB_QUEUE !== 'true';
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
  });
  connection.on('error', (err) => {
    console.error('bullmq redis connection error', err?.message || err);
  });
  return connection;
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
  closeBullmqConnection,
};
