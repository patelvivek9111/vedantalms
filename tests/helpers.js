const mongoose = require('mongoose');
const fs = require('fs');
const net = require('net');
const path = require('path');

const URI_FILE = path.join(__dirname, '.mongo-memory-uri');

const MONGO_CONNECT_OPTS = {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
  bufferCommands: false,
};

let recoveryServer = null;

function readMemoryUri() {
  if (!fs.existsSync(URI_FILE)) return '';
  return fs.readFileSync(URI_FILE, 'utf8').trim();
}

function mongoTarget(uri) {
  const match = String(uri || '').match(/^mongodb:\/\/([^/:?]+):(\d+)/i);
  if (!match) return null;
  return { host: match[1], port: Number(match[2]) };
}

function sameMongoTarget(left, right) {
  const a = mongoTarget(left);
  const b = mongoTarget(right);
  return Boolean(a && b && a.host === b.host && a.port === b.port);
}

function portAcceptsConnections(host, port, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const finish = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function resolveTestMongoUri(explicitUri) {
  const fromFile = readMemoryUri();
  // Prefer the URI written for this Jest run. Test files often capture
  // process.env.MONGODB_URI at load time, which goes stale if the server moves.
  if (fromFile && (!explicitUri || sameMongoTarget(explicitUri, fromFile) || explicitUri === fromFile)) {
    process.env.MONGODB_URI = fromFile;
    return fromFile;
  }
  if (explicitUri) return explicitUri;
  if (fromFile) {
    process.env.MONGODB_URI = fromFile;
    return fromFile;
  }
  return process.env.MONGODB_URI;
}

async function restartSharedMemoryMongo(deadUri) {
  const useAtlas =
    process.env.JEST_USE_ATLAS_MONGO === '1' ||
    process.env.JEST_USE_ATLAS_MONGO === 'true';
  if (useAtlas) return null;

  const fileUri = readMemoryUri();
  if (!fileUri || !sameMongoTarget(deadUri, fileUri)) return null;

  const target = mongoTarget(fileUri);
  if (target && (await portAcceptsConnections(target.host, target.port))) {
    return fileUri;
  }

  if (!recoveryServer) {
    const { createMongoMemoryServer } = require('./mongoMemoryServer');
    recoveryServer = await createMongoMemoryServer();
    const nextUri = recoveryServer.getUri();
    fs.writeFileSync(URI_FILE, nextUri, 'utf8');
    process.env.MONGODB_URI = nextUri;
    process.once('beforeExit', () => {
      const server = recoveryServer;
      recoveryServer = null;
      if (server) server.stop().catch(() => {});
    });
  }

  return recoveryServer.getUri();
}

/**
 * Wait for MongoDB connection to be established.
 * Works with the shared in-memory server from tests/globalSetup.js or any explicit URI.
 * @param {string} [uri] - MongoDB connection URI (defaults to process.env.MONGODB_URI)
 */
const waitForMongoConnection = async (uri) => {
  uri = resolveTestMongoUri(uri);
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }

  mongoose.set('bufferCommands', false);

  if (mongoose.connection.readyState === 1) {
    return;
  }

  if (mongoose.connection.readyState === 2) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('MongoDB connection timed out while connecting')),
        20_000
      );
      mongoose.connection.once('connected', () => {
        clearTimeout(timeout);
        resolve();
      });
      mongoose.connection.once('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
    if (mongoose.connection.readyState === 1) {
      return;
    }
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  try {
    await mongoose.connect(uri, MONGO_CONNECT_OPTS);
  } catch (err) {
    const fallback = resolveTestMongoUri();
    let nextUri = fallback && fallback !== uri ? fallback : null;
    if (!nextUri) {
      nextUri = await restartSharedMemoryMongo(uri);
    }
    if (nextUri && nextUri !== uri) {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
      await mongoose.connect(nextUri, MONGO_CONNECT_OPTS);
    } else {
      const target = mongoTarget(uri);
      const where = target ? `${target.host}:${target.port}` : uri;
      const wrapped = new Error(
        `Test MongoDB is not reachable at ${where}. The in-memory server for this Jest run stopped or never started.`
      );
      wrapped.cause = err;
      throw wrapped;
    }
  }

  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB connection not ready after connect');
  }
};

module.exports = {
  waitForMongoConnection,
  resolveTestMongoUri,
};
