const fs = require('fs');
const path = require('path');
const r2 = require('../../utils/r2');

/**
 * Cloudflare R2 storage. Objects are private, so uploads return a key and no URL.
 */
class R2StorageAdapter {
  constructor() {
    this.name = 'r2';
  }

  async uploadFile(file, options = {}) {
    const key = options.relativePath || file.filename || path.basename(file.path || `upload-${Date.now()}`);
    const body = file.buffer || (file.path ? await fs.promises.readFile(file.path) : null);
    if (!body) throw new Error('Unsupported upload file payload');
    await r2.putObject(key, body, { contentType: file.mimetype });
    if (file.path) await fs.promises.unlink(file.path).catch(() => {});
    return { path: key, url: null, bucket: r2.r2Bucket(), provider: this.name };
  }

  getCapabilities() {
    return {
      supportsSignedUrls: false,
      supportsStreamingExports: false,
      supportsVersioning: false,
      supportsLifecycleRules: false,
    };
  }
}

module.exports = { R2StorageAdapter };
