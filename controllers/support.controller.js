const svc = require('../services/support/support.service');
const { streamAssetToResponse } = require('./file.controller');

function sendError(res, req, err) {
  const status = err.status || err.statusCode;
  if (status) return res.status(status).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'Check the form and try again.' });
  }
  console.error('Support request failed:', req.baseUrl + req.path, err.message);
  return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
}

const handle = (fn, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (err) {
    sendError(res, req, err);
  }
};

const meta = (req) => ({ ip: req.ip, requestId: req.requestId });
const guestToken = (req) => req.get('x-support-token');

exports.create = handle((req) => svc.createRequest(req.user, req.body, req.files, meta(req)), 201);
exports.createGuest = handle((req) => {
  // A field people never see. Only form-filling robots put something in it.
  if (req.body?.website) return { number: 1000, token: '', level: 'platform', school: null };
  return svc.createGuestRequest(req.body);
}, 201);
exports.getGuest = handle((req) => svc.getGuestRequest(guestToken(req)));
exports.replyGuest = handle((req) => svc.guestReply(guestToken(req), req.body));
exports.mine = handle((req) => svc.listMine(req.user));
exports.get = handle((req) => svc.getRequest(req.user, req.params.id));
exports.reply = handle((req) => svc.reply(req.user, req.params.id, req.body, req.files, meta(req)));
exports.update = handle((req) => svc.updateRequest(req.user, req.params.id, req.body));
exports.escalate = handle((req) => svc.moveRequest(req.user, req.params.id, 'platform', req.body));
exports.sendBack = handle((req) => svc.moveRequest(req.user, req.params.id, 'school', req.body));
exports.staff = handle((req) => svc.getStaff(req.user, req.params.id));
exports.desk = handle((req) => svc.listDesk(req.user, req.query));
exports.settings = handle((req) => svc.getSettings(req.user));
exports.saveSettings = handle((req) => svc.putSettings(req.user, req.body));
exports.status = handle(() => svc.getStatus());
exports.createNotice = handle((req) => svc.saveNotice(req.user, null, req.body), 201);
exports.updateNotice = handle((req) => svc.saveNotice(req.user, req.params.id, req.body));
exports.removeNotice = handle((req) => svc.removeNotice(req.params.id));
exports.feedback = handle((req) => svc.addFeedback(req.params.slug, req.body));
exports.feedbackReport = handle(() => svc.feedbackReport());

exports.file = async (req, res) => {
  try {
    const asset = await svc.getFile(req.user, req.params.id, req.params.fileId);
    res.setHeader('Cache-Control', 'private, no-store');
    await streamAssetToResponse(req, res, asset, { download: true, allowRedirect: false });
  } catch (err) {
    if (!res.headersSent) sendError(res, req, err);
  }
};
