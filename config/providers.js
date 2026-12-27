/**
 * Provider configuration (Phase P5) — environment-driven, single active provider per category.
 * No multi-cloud wiring; preparation for future swaps only.
 */

const PROVIDERS = {
  storage: process.env.STORAGE_PROVIDER || 'auto', // auto | local | cloudinary | r2
  cache: process.env.CACHE_PROVIDER || 'auto', // auto | redis | memory
  queue: process.env.QUEUE_PROVIDER || 'auto', // auto | bullmq | inline
  export: process.env.EXPORT_PROVIDER || 'local', // local (filesystem manifests)
};

const CAPABILITIES = {
  local: {
    supportsSignedUrls: false,
    supportsStreamingExports: false,
    supportsVersioning: false,
    supportsLifecycleRules: false,
  },
  cloudinary: {
    supportsSignedUrls: false,
    supportsStreamingExports: false,
    supportsVersioning: false,
    supportsLifecycleRules: false,
  },
  r2: {
    supportsSignedUrls: false,
    supportsStreamingExports: false,
    supportsVersioning: false,
    supportsLifecycleRules: false,
  },
  redis: {
    supportsDistributedLocks: true,
    supportsTTL: true,
  },
  memory: {
    supportsDistributedLocks: false,
    supportsTTL: true,
  },
  bullmq: {
    supportsRetries: true,
    supportsDeadLetter: false,
    supportsDelayedJobs: true,
  },
  inline: {
    supportsRetries: false,
    supportsDeadLetter: false,
    supportsDelayedJobs: false,
  },
};

function resolveStorageProvider() {
  if (PROVIDERS.storage === 'local') return 'local';
  if (PROVIDERS.storage === 'cloudinary') return 'cloudinary';
  if (PROVIDERS.storage === 'r2') return 'r2';
  const { isCloudinaryConfigured } = require('../utils/cloudinary');
  if (isCloudinaryConfigured()) return 'cloudinary';
  const { isR2Configured } = require('../utils/r2');
  return isR2Configured() ? 'r2' : 'local';
}

/** True when the credentials for the selected object storage are present. */
function isObjectStorageConfigured() {
  if (resolveStorageProvider() === 'r2') return require('../utils/r2').isR2Configured();
  return require('../utils/cloudinary').isCloudinaryConfigured();
}

function resolveCacheProvider() {
  if (PROVIDERS.cache === 'memory') return 'memory';
  if (PROVIDERS.cache === 'redis') return 'redis';
  const { isRedisConfigured } = require('../utils/bullmqConnection');
  return isRedisConfigured() ? 'redis' : 'memory';
}

function resolveQueueProvider() {
  if (PROVIDERS.queue === 'inline') return 'inline';
  if (PROVIDERS.queue === 'bullmq') return 'bullmq';
  const { isRedisConfigured } = require('../utils/bullmqConnection');
  return isRedisConfigured() && process.env.FORCE_INLINE_JOBS !== 'true' ? 'bullmq' : 'inline';
}

function getProviderCapabilities(providerKey) {
  return CAPABILITIES[providerKey] || {};
}

function getActiveProviders() {
  return {
    storage: resolveStorageProvider(),
    cache: resolveCacheProvider(),
    queue: resolveQueueProvider(),
    export: PROVIDERS.export,
  };
}

module.exports = {
  PROVIDERS,
  CAPABILITIES,
  resolveStorageProvider,
  isObjectStorageConfigured,
  resolveCacheProvider,
  resolveQueueProvider,
  getProviderCapabilities,
  getActiveProviders,
};
