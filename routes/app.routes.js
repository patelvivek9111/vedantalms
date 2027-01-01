const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { protect } = require('../middleware/auth');
const { extractTokenFromRequest } = require('../utils/authCookie');
const { registerDevice, removeDevice } = require('../services/app/push.service');
const { exchange, renew } = require('../services/app/appSignIn.service');

/** What only the phone app calls. The website uses none of these. */
const router = express.Router();

const exchangeLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many tries. Wait a few minutes and try again.' },
  skip: () => process.env.NODE_ENV !== 'production',
});

const handle = (work) => async (req, res) => {
  try {
    res.json({ success: true, ...(await work(req)) });
  } catch (error) {
    if (!error.statusCode) console.error('app_route_failed', error);
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Something went wrong.' });
  }
};

/** A phone must belong to the person holding it, never to someone being acted as. */
function asYourself(req, res, next) {
  if (req.isStudentView || req.isImpersonating) {
    return res.status(403).json({ success: false, message: 'Switch back to your own account first.' });
  }
  return next();
}

/** Lets a later server change ask old copies of the app to update. */
router.get('/version', (req, res) => {
  res.json({
    success: true,
    minimum: process.env.APP_IOS_MIN_VERSION || '0',
    storeUrl: process.env.APP_IOS_STORE_URL || '',
  });
});

/** Turns a sign-in that was just made into the app's longer one, and renews it while the app is in use. */
router.post(
  '/session',
  protect,
  asYourself,
  handle(async (req) => ({ token: await renew(req.user._id, extractTokenFromRequest(req)) }))
);

router.post('/sso/exchange', exchangeLimit, handle(async (req) => ({ token: await exchange(req.body) })));

router.post('/devices', protect, asYourself, handle((req) => registerDevice(req.user._id, req.body)));
router.post('/devices/remove', protect, handle((req) => removeDevice(req.user._id, req.body?.token)));

module.exports = router;
