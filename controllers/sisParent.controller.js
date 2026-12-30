const parent = require('../services/sis/parentApp.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const circulars = require('../services/sis/circulars.service');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'That already exists' });
      console.error('Parent app request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

// Parent
exports.children = handle((req, ctx) => parent.children(ctx));
exports.attendance = handle((req, ctx) => parent.childAttendance(ctx, req.params.studentId, req.query));
exports.timetable = handle((req, ctx) => parent.childTimetable(ctx, req.params.studentId));
exports.homework = handle((req, ctx) => parent.childHomework(ctx, req.params.studentId));
exports.grades = handle((req, ctx) => parent.childLiveGrades(ctx, req.params.studentId));
exports.courses = handle((req, ctx) => parent.childCourses(ctx, req.params.studentId));
exports.courseGrades = handle((req, ctx) => parent.childCourseGrades(ctx, req.params.studentId, req.params.courseId));
exports.leave = handle((req, ctx) => parent.childLeave(ctx, req.params.studentId));
exports.requestLeave = handle((req, ctx) => parent.requestLeave(ctx, req.params.studentId, req.body), { created: true });
exports.cancelLeave = handle((req, ctx) => parent.cancelLeave(ctx, req.params.studentId, req.params.leaveId));
exports.consents = handle((req, ctx) => parent.childConsents(ctx, req.params.studentId));
exports.decideConsent = handle((req, ctx) => parent.decideConsent(ctx, req.params.studentId, req.body), { created: true });
exports.threads = handle((req, ctx) => parent.parentThreads(ctx, req.params.studentId));
exports.startThread = handle((req, ctx) => parent.parentStartThread(ctx, req.params.studentId, req.body), { created: true });
exports.reply = handle((req, ctx) => parent.parentReply(ctx, req.params.studentId, req.params.threadId, req.body));
exports.markRead = handle((req, ctx) => parent.markParentRead(ctx, req.params.studentId, req.params.threadId));

exports.notices = handle((req, ctx) => circulars.inbox(ctx, req.query));
exports.readNotice = handle((req, ctx) => circulars.markRead(ctx, req.params.id));

// Staff
exports.staffThreads = handle((req, ctx) => parent.staffThreads(ctx, req.query));
exports.staffReply = handle((req, ctx) => parent.staffReply(ctx, req.params.threadId, req.body));
exports.staffUpdate = handle((req, ctx) => parent.staffUpdate(ctx, req.params.threadId, req.body));

// Office
exports.grantAccess = handle((req, ctx) => parent.grantAppAccess(ctx, req.params.guardianId));
exports.revokeAccess = handle((req, ctx) => parent.revokeAppAccess(ctx, req.params.guardianId));
