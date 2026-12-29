const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const c = require('../controllers/support.controller');

const router = express.Router();

const limiter = (max, message) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message },
    skip: () =>
      process.env.NODE_ENV === 'production'
        ? process.env.DISABLE_RATE_LIMIT === 'true'
        : process.env.ENFORCE_RATE_LIMIT_IN_DEV !== 'true',
  });
const tooMany = 'Too many messages from this network. Wait 15 minutes and try again.';
// Schools often share one public address, so the signed-out limit leaves room for a classroom.
const guestCreateLimit = limiter(parseInt(process.env.SUPPORT_GUEST_MAX || '15', 10), tooMany);
const publicLimit = limiter(parseInt(process.env.SUPPORT_PUBLIC_MAX || '300', 10), 'Too many tries. Wait a few minutes and try again.');
const userLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: parseInt(process.env.SUPPORT_USER_MAX || '30', 10),
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'You have sent a lot of messages. Wait an hour and try again.' },
  // Staff answer many people in an hour.
  skip: (req) => ['admin', 'registrar', 'platform_admin'].includes(req.user.role) || process.env.NODE_ENV !== 'production',
});

/** Nobody may write as someone else: not in Student View, not while acting as another user. */
function asYourself(req, res, next) {
  if (req.isStudentView || req.isImpersonating) {
    return res.status(403).json({ success: false, message: 'Switch back to your own account to use help requests.' });
  }
  return next();
}

const signedIn = [protect, asYourself];
const platform = [protect, authorize('platform_admin')];
const files = upload.array('files', 3);

router.get('/status', c.status);
router.post('/articles/:slug/feedback', publicLimit, c.feedback);
router.post('/guest', guestCreateLimit, c.createGuest);
router.get('/guest', publicLimit, c.getGuest);
router.post('/guest/messages', guestCreateLimit, c.replyGuest);
router.post('/guest/rating', publicLimit, c.rateGuest);

router.get('/settings', signedIn, c.settings);
router.put('/settings', signedIn, c.saveSettings);
router.get('/desk', signedIn, c.desk);
router.get('/desk/waiting', signedIn, c.deskWaiting);
router.get('/desk/choices', signedIn, c.deskChoices);
router.get('/desk/people', signedIn, c.deskPeople);
router.get('/desk/report', signedIn, c.deskReport);
router.get('/desk/export', signedIn, c.deskExport);
router.get('/desk/config', signedIn, c.deskConfig);
router.put('/desk/config', signedIn, c.saveDeskConfig);
router.post('/desk/requests', signedIn, c.deskCreate);
router.post('/desk/bulk', signedIn, c.deskBulk);
router.get('/desk/saved-replies', signedIn, c.savedReplies);
router.post('/desk/saved-replies', signedIn, c.addSavedReply);
router.put('/desk/saved-replies/:id', signedIn, c.updateSavedReply);
router.delete('/desk/saved-replies/:id', signedIn, c.removeSavedReply);
router.get('/requests', signedIn, c.mine);
router.post('/requests', signedIn, userLimit, files, c.create);
router.get('/requests/:id', signedIn, c.get);
router.patch('/requests/:id', signedIn, c.update);
router.get('/requests/:id/staff', signedIn, c.staff);
router.post('/requests/:id/messages', signedIn, userLimit, files, c.reply);
router.post('/requests/:id/rating', signedIn, c.rate);
router.post('/requests/:id/pulse', signedIn, c.pulse);
router.post('/requests/:id/merge', signedIn, c.merge);
router.post('/requests/:id/escalate', signedIn, c.escalate);
router.post('/requests/:id/send-back', signedIn, c.sendBack);
router.get('/requests/:id/files/:fileId', signedIn, c.file);

router.post('/notices', platform, c.createNotice);
router.patch('/notices/:id', platform, c.updateNotice);
router.delete('/notices/:id', platform, c.removeNotice);
router.get('/article-feedback', platform, c.feedbackReport);

module.exports = router;
