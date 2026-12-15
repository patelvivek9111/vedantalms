const express = require('express');
const { rateLimit } = require('express-rate-limit');
const transcriptIssuance = require('../services/transcriptIssuance.service');
const admissions = require('../services/sis/admissions.service');

const router = express.Router();

/**
 * Public transcript verification (no auth).
 * GET /api/public/transcript/verify/:hash
 */
router.get('/transcript/verify/:hash', async (req, res) => {
  try {
    const data = await transcriptIssuance.verifyByHash(req.params.hash);
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message,
      code: err.code,
    });
  }
});

/**
 * Certificate check behind the QR code (no auth).
 * GET /api/public/certificates/verify/:code
 */
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.CERT_VERIFY_MAX || '60', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many checks. Please try again later.' },
  skip: () =>
    process.env.NODE_ENV === 'production'
      ? process.env.DISABLE_RATE_LIMIT === 'true'
      : process.env.ENFORCE_RATE_LIMIT_IN_DEV !== 'true',
});

router.get('/certificates/verify/:code', verifyLimiter, async (req, res) => {
  try {
    const data = await require('../services/sis/certificates.service').verify(req.params.code);
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Something went wrong', code: err.code });
  }
});

/**
 * Online admission form (no auth). The token in the link picks the school and intake.
 * GET  /api/public/admissions/:token  → what the form needs
 * POST /api/public/admissions/:token  → submit an application
 */
const admissionFormLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.ADMISSION_FORM_MAX || '10', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many submissions. Please try again later.' },
  // Same switch as the API limits in server.js: on in production, off in dev/test unless asked for.
  skip: () =>
    process.env.NODE_ENV === 'production'
      ? process.env.DISABLE_RATE_LIMIT === 'true'
      : process.env.ENFORCE_RATE_LIMIT_IN_DEV !== 'true',
});

function publicError(res, err) {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: 'Please check the details and try again.' });
  console.error('Public admission form failed:', err.message);
  return res.status(500).json({ success: false, message: 'Something went wrong' });
}

router.get('/admissions/:token', async (req, res) => {
  try {
    return res.json({ success: true, data: await admissions.publicForm(req.params.token) });
  } catch (err) {
    return publicError(res, err);
  }
});

router.post('/admissions/:token', admissionFormLimiter, async (req, res) => {
  try {
    const data = await admissions.submitPublicApplication(req.params.token, req.body, { ip: req.ip });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return publicError(res, err);
  }
});

/**
 * Bus tracking link, used by the attendant's phone or a GPS box (no login; the token is the key).
 * Positions come every few seconds, so the limit is per token and generous.
 */
const transport = require('../controllers/sisTransport.controller');
const trackLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.BUS_TRACK_MAX || '60', 10),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `bus:${String(req.params.token || '').slice(0, 64)}`,
  message: { success: false, message: 'Too many updates. Please slow down.' },
  skip: () =>
    process.env.NODE_ENV === 'production'
      ? process.env.DISABLE_RATE_LIMIT === 'true'
      : process.env.ENFORCE_RATE_LIMIT_IN_DEV !== 'true',
});
router.get('/transport/track/:token', trackLimiter, transport.trackerView);
router.post('/transport/track/:token/trip', trackLimiter, transport.startTrip);
router.post('/transport/track/:token/trip/end', trackLimiter, transport.endTrip);
router.post('/transport/track/:token/position', trackLimiter, transport.position);
router.post('/transport/track/:token/mark', trackLimiter, transport.mark);

module.exports = router;
