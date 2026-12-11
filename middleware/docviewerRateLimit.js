const rateLimit = require('express-rate-limit');
const { incrWithExpire } = require('../utils/cache');

/**
 * Redis-backed counter when available; otherwise express-rate-limit memory store.
 * Caps annotate writes and heavy PDF document/download traffic under multi-user load.
 */

function redisOrMemoryLimiter({ windowMs, max, message, prefix }) {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));

  return async function docviewerLimiter(req, res, next) {
    const userKey = req.user?._id ? String(req.user._id) : req.ip || 'anon';
    const key = `${prefix}:${userKey}`;
    const count = await incrWithExpire(key, windowSec);
    if (count != null) {
      if (count > max) {
        return res.status(429).json({
          success: false,
          message: message || 'Too many DocViewer requests. Please retry shortly.',
        });
      }
      return next();
    }

    // Fallback: per-process memory limiter (lazy-created once).
    if (!docviewerLimiter._memory) {
      docviewerLimiter._memory = rateLimit({
        windowMs,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { success: false, message },
      });
    }
    return docviewerLimiter._memory(req, res, next);
  };
}

const documentLimiter = redisOrMemoryLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.DOCVIEWER_DOCUMENT_RATE_MAX) || 120,
  prefix: 'docviewer:rl:document',
  message: 'Too many document downloads. Please retry shortly.',
});

const downloadLimiter = redisOrMemoryLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.DOCVIEWER_DOWNLOAD_RATE_MAX) || 30,
  prefix: 'docviewer:rl:download',
  message: 'Too many annotated PDF downloads. Please retry shortly.',
});

const annotateWriteLimiter = redisOrMemoryLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.DOCVIEWER_ANNOTATE_RATE_MAX) || 180,
  prefix: 'docviewer:rl:annotate',
  message: 'Too many annotation writes. Please retry shortly.',
});

module.exports = {
  documentLimiter,
  downloadLimiter,
  annotateWriteLimiter,
};
