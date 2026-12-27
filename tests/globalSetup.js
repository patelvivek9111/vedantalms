'use strict';

const fs = require('fs');
const path = require('path');
const { createMongoMemoryServer } = require('./mongoMemoryServer');
const { createJestArtifactsRoot } = require('./exportPaths');

const URI_FILE = path.join(__dirname, '.mongo-memory-uri');

/**
 * Start a shared in-memory MongoDB for Jest workers.
 * Cleanup is in tests/globalTeardown.js — Jest ignores a function returned here.
 * Set JEST_USE_ATLAS_MONGO=1 to keep using MONGODB_URI from the environment instead.
 */
module.exports = async () => {
  const useAtlas =
    process.env.JEST_USE_ATLAS_MONGO === '1' ||
    process.env.JEST_USE_ATLAS_MONGO === 'true';

  if (!useAtlas) {
    const mongoServer = await createMongoMemoryServer();
    const uri = mongoServer.getUri();
    fs.writeFileSync(URI_FILE, uri, 'utf8');
    globalThis.__LMS_JEST_MONGO__ = mongoServer;
  }

  createJestArtifactsRoot();
};
