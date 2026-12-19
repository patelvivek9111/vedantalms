// Jest setup file for test configuration
// This file runs before each test suite

const fs = require('fs');
const path = require('path');
const { applyJestExportPaths } = require('./exportPaths');

// ExcelJS's streaming reader uses a data/pause loop that drops unzipper entry
// bytes, so workbook.xml is sometimes empty and sheet lookup crashes. Node's
// stream iterator keeps those bytes. destroyOnReturn is off so stopping a
// consumer does not abort unzipper's pipeline.
{
  const iteratePath = require.resolve('exceljs/lib/utils/iterate-stream');
  require(iteratePath);
  require.cache[iteratePath].exports = async function* iterateStream(stream) {
    const iterator = typeof stream.iterator === 'function'
      ? stream.iterator({ destroyOnReturn: false })
      : stream[Symbol.asyncIterator]();
    yield* iterator;
  };
}

// Redirect export artifacts away from repo uploads/ before any service modules load.
applyJestExportPaths();

// MongoDB driver 7 loads the `os` module with a dynamic import() to build the
// handshake metadata. Jest's CommonJS sandbox cannot run dynamic import() without
// --experimental-vm-modules, so the driver silently sends empty metadata and the
// server refuses the connection ("Missing required sub-document 'driver'").
// Tests only: hand the driver Node's os module directly. Outside Jest (the app,
// workers, scripts) the dynamic import works and nothing here runs.
{
  const runtimeAdapters = require('mongodb/lib/runtime_adapters');
  const os = require('os');
  runtimeAdapters.resolveRuntimeAdapters = async (options) => ({
    os: options?.runtimeAdapters?.os ?? os,
  });
}

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-jwt';
// Quiet pino / pino-http when tests load server.js (avoids JSON noise on stdout).
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';

const useAtlas =
  process.env.JEST_USE_ATLAS_MONGO === '1' ||
  process.env.JEST_USE_ATLAS_MONGO === 'true';

const memoryUriFile = path.join(__dirname, '.mongo-memory-uri');
if (!useAtlas && fs.existsSync(memoryUriFile)) {
  process.env.MONGODB_URI = fs.readFileSync(memoryUriFile, 'utf8').trim();
} else {
  process.env.MONGODB_URI =
    process.env.MONGODB_URI || 'mongodb://localhost:27017/lms-test';
}

// Increase timeout for async operations
jest.setTimeout(120000);

const mongoose = require('mongoose');

// Fail fast when disconnected instead of buffering until Jest hook timeout.
mongoose.set('bufferCommands', false);

// Close MongoDB pool after each file so Jest workers exit cleanly (mongoose reconnects on next query).
afterAll(async () => {
  await mongoose.disconnect().catch(() => {});
});

// Mute expected middleware / negative-path console noise during tests.
const noop = () => {};
if (!process.env.JEST_VERBOSE_LOGS) {
  Object.assign(console, {
    log: noop,
    info: noop,
    debug: noop,
    trace: noop,
    warn: noop,
    error: noop,
  });
}
