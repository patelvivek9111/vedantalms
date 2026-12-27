'use strict';

const fs = require('fs');
const path = require('path');
const { removeJestArtifactsRoot } = require('./exportPaths');

const URI_FILE = path.join(__dirname, '.mongo-memory-uri');

/**
 * Stop the shared in-memory MongoDB started by tests/globalSetup.js.
 * Jest does not call a function returned from globalSetup, so cleanup lives here.
 */
module.exports = async () => {
  const mongoServer = globalThis.__LMS_JEST_MONGO__;
  if (mongoServer) {
    await mongoServer.stop().catch(() => {});
    globalThis.__LMS_JEST_MONGO__ = null;
  }

  try {
    fs.unlinkSync(URI_FILE);
  } catch (_) {
    /* already removed */
  }

  removeJestArtifactsRoot();
};
