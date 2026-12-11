const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { paths, isPathInside } = require('../../config/paths');
const { readStoredContent } = require('../fileStorage.service');
const { getRedisClient } = require('../../utils/cache');

const PDF_MIME = new Set(['application/pdf']);

const OFFICE_MIME = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

const OFFICE_EXT = new Set(['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls']);

/** In-process singleflight for the same cache key. */
const inflightByKey = new Map();
/** Local LibreOffice concurrency gate (per Node process). */
let activeConverts = 0;
const convertWaiters = [];

function maxConvertConcurrency() {
  const n = Number(process.env.DOCVIEWER_CONVERT_CONCURRENCY);
  return Number.isFinite(n) && n > 0 ? Math.min(8, Math.floor(n)) : 2;
}

function assetExt(asset) {
  const fromExt = String(asset?.extension || '')
    .replace(/^\./, '')
    .toLowerCase();
  if (fromExt) return fromExt;
  const name = String(asset?.originalName || '').toLowerCase();
  const m = name.match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function isPdfAsset(asset) {
  const mime = String(asset?.mimeType || '').toLowerCase();
  if (PDF_MIME.has(mime)) return true;
  return assetExt(asset) === 'pdf';
}

function isOfficeAsset(asset) {
  const mime = String(asset?.mimeType || '').toLowerCase();
  if (OFFICE_MIME.has(mime)) return true;
  return OFFICE_EXT.has(assetExt(asset));
}

function isConvertibleAsset(asset) {
  return isPdfAsset(asset) || isOfficeAsset(asset);
}

function resolveLibreOfficeBinary() {
  const fromEnv = String(process.env.DOCVIEWER_LIBREOFFICE_PATH || '').trim();
  if (fromEnv) return fromEnv;
  return process.platform === 'win32' ? 'soffice.exe' : 'soffice';
}

/** LibreOffice needs an isolated profile for reliable headless convert (esp. Windows + concurrency). */
function toLibreOfficeFileUri(absPath) {
  const resolved = path.resolve(absPath).replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(resolved)) {
    return `file:///${resolved}`;
  }
  return `file://${resolved.startsWith('/') ? resolved : `/${resolved}`}`;
}

function cacheDir() {
  const dir = path.join(paths.uploads, 'docviewer-converted');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cachePathFor(asset) {
  const id = String(asset._id || asset.id || 'unknown');
  const checksum = String(asset.checksumSha256 || asset.size || '0').slice(0, 64);
  return path.join(cacheDir(), `${id}-${checksum}.pdf`);
}

function convertLockKey(asset) {
  const id = String(asset._id || asset.id || 'unknown');
  const checksum = String(asset.checksumSha256 || asset.size || '0').slice(0, 64);
  return `docviewer:convert-lock:${id}:${checksum}`;
}

async function withConvertSlot(fn) {
  const max = maxConvertConcurrency();
  while (activeConverts >= max) {
    await new Promise((resolve) => convertWaiters.push(resolve));
  }
  activeConverts += 1;
  try {
    return await fn();
  } finally {
    activeConverts -= 1;
    const next = convertWaiters.shift();
    if (next) next();
  }
}

async function acquireConvertLock(asset, ttlSeconds = 120) {
  const client = getRedisClient();
  if (!client) return { acquired: true, release: async () => {} };
  const key = convertLockKey(asset);
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const ok = await client.set(key, token, 'EX', ttlSeconds, 'NX');
    if (ok !== 'OK') {
      return { acquired: false, release: async () => {} };
    }
    return {
      acquired: true,
      release: async () => {
        try {
          const cur = await client.get(key);
          if (cur === token) await client.del(key);
        } catch {
          /* ignore */
        }
      },
    };
  } catch {
    return { acquired: true, release: async () => {} };
  }
}

async function waitForCachedPdf(cached, attempts = 40, delayMs = 500) {
  for (let i = 0; i < attempts; i += 1) {
    if (fs.existsSync(cached) && isPathInside(paths.uploads, cached)) {
      return fs.readFileSync(cached);
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return null;
}

function runLibreOffice(binary, args, { cwd, timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => {
      child.kill();
      const err = new Error('Office to PDF conversion timed out');
      err.statusCode = 503;
      reject(err);
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      const wrapped = new Error(
        `LibreOffice not available for Office conversion (${err.message}). Set DOCVIEWER_LIBREOFFICE_PATH.`
      );
      wrapped.statusCode = 503;
      reject(wrapped);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else {
        const err = new Error(
          `Office to PDF conversion failed${stderr ? `: ${stderr.trim()}` : ''}`
        );
        err.statusCode = 503;
        reject(err);
      }
    });
  });
}

/**
 * Convert an Office file on disk to PDF via LibreOffice.
 * Overridable in tests via module.exports.convertOfficeToPdf.
 */
async function convertOfficeToPdf(inputPath, outDir) {
  const binary = resolveLibreOfficeBinary();
  fs.mkdirSync(outDir, { recursive: true });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-lo-profile-'));
  try {
    await runLibreOffice(binary, [
      `-env:UserInstallation=${toLibreOfficeFileUri(profileDir)}`,
      '--headless',
      '--nologo',
      '--nofirststartwizard',
      '--convert-to',
      'pdf',
      '--outdir',
      outDir,
      inputPath,
    ]);
    const base = path.basename(inputPath, path.extname(inputPath));
    const expected = path.join(outDir, `${base}.pdf`);
    if (!fs.existsSync(expected)) {
      const err = new Error('Office conversion produced no PDF output');
      err.statusCode = 503;
      throw err;
    }
    return expected;
  } finally {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function materializeAssetToTemp(asset) {
  const buf = await readStoredContent(asset);
  const ext = assetExt(asset) || 'bin';
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-office-'));
  const inputPath = path.join(tmpRoot, `source.${ext}`);
  fs.writeFileSync(inputPath, buf);
  return { tmpRoot, inputPath };
}

async function convertAndCache(asset, cached) {
  const lock = await acquireConvertLock(asset);
  if (!lock.acquired) {
    const waited = await waitForCachedPdf(cached);
    if (waited) return waited;
    const err = new Error('Office conversion is busy; retry shortly');
    err.statusCode = 503;
    throw err;
  }

  try {
    if (fs.existsSync(cached) && isPathInside(paths.uploads, cached)) {
      return fs.readFileSync(cached);
    }
    return await withConvertSlot(async () => {
      if (fs.existsSync(cached) && isPathInside(paths.uploads, cached)) {
        return fs.readFileSync(cached);
      }
      const { tmpRoot, inputPath } = await materializeAssetToTemp(asset);
      try {
        const outDir = path.join(tmpRoot, 'out');
        const produced = await module.exports.convertOfficeToPdf(inputPath, outDir);
        const pdfBuf = fs.readFileSync(produced);
        fs.writeFileSync(cached, pdfBuf);
        return pdfBuf;
      } finally {
        try {
          fs.rmSync(tmpRoot, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    });
  } finally {
    await lock.release();
  }
}

/**
 * Return PDF bytes for a FileAsset (native PDF or converted+cached Office).
 */
async function ensurePdfBuffer(asset) {
  if (!asset) {
    const err = new Error('File asset required');
    err.statusCode = 400;
    throw err;
  }

  if (isPdfAsset(asset)) {
    return readStoredContent(asset);
  }

  if (!isOfficeAsset(asset)) {
    const err = new Error('DocViewer supports PDF and Office (DOCX/PPTX/XLSX) files only');
    err.statusCode = 415;
    throw err;
  }

  const cached = cachePathFor(asset);
  if (fs.existsSync(cached) && isPathInside(paths.uploads, cached)) {
    return fs.readFileSync(cached);
  }

  const key = convertLockKey(asset);
  if (inflightByKey.has(key)) {
    return inflightByKey.get(key);
  }

  const promise = convertAndCache(asset, cached).finally(() => {
    inflightByKey.delete(key);
  });
  inflightByKey.set(key, promise);
  return promise;
}

module.exports = {
  PDF_MIME,
  OFFICE_MIME,
  isPdfAsset,
  isOfficeAsset,
  isConvertibleAsset,
  resolveLibreOfficeBinary,
  convertOfficeToPdf,
  ensurePdfBuffer,
  cachePathFor,
  maxConvertConcurrency,
};
