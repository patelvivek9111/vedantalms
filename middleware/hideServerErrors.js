/**
 * In production, keep internal error text out of 500 responses.
 *
 * Many controllers answer failures with `res.status(500).json({ message: error.message })`,
 * which can expose database, file-system or library details to any user. This wraps
 * res.json so a 500 body is replaced with a generic message plus the request id; the
 * original message is logged so it can still be traced from that id.
 *
 * Only status 500 is touched: 4xx and other 5xx (such as 503 maintenance) keep their text.
 * Set EXPOSE_ERROR_DETAILS=true to turn this off.
 */
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

function isEnabled() {
  if (String(process.env.EXPOSE_ERROR_DETAILS || '').toLowerCase() === 'true') return false;
  return process.env.NODE_ENV === 'production' || process.env.HIDE_ERROR_DETAILS === 'true';
}

function hideServerErrors(req, res, next) {
  if (!isEnabled()) return next();

  const originalJson = res.json.bind(res);
  res.json = function hideServerErrorJson(body) {
    if (res.statusCode !== 500 || !body || typeof body !== 'object' || Array.isArray(body)) {
      return originalJson(body);
    }
    const detail = body.message || body.error || body.details;
    console.error('[server-error]', JSON.stringify({
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl && req.originalUrl.split('?')[0],
      detail: detail === undefined ? undefined : String(detail).slice(0, 500),
    }));
    const safe = { message: GENERIC_MESSAGE, requestId: req.requestId };
    if (Object.prototype.hasOwnProperty.call(body, 'success')) safe.success = false;
    if (Object.prototype.hasOwnProperty.call(body, 'error')) safe.error = GENERIC_MESSAGE;
    return originalJson(safe);
  };
  return next();
}

module.exports = { hideServerErrors, GENERIC_MESSAGE };
