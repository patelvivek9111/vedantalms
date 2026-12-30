const classes = require('../services/sis/classes.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');
const { permissionRole } = require('../utils/roles');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, role: permissionRole(req.user), ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'That clashes with an existing entry', code: 'DUPLICATE' });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('SIS classes request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.listClasses = handle((req, ctx) => classes.listClasses(ctx, req.query));
exports.listClassLevels = handle((req, ctx) => classes.listClassLevels(ctx, req.query));
exports.listUnplacedClasses = handle((req, ctx) => classes.listUnplacedClasses(ctx, req.query));
exports.createClass = handle((req, ctx) => classes.createClass(ctx, req.body), { created: true });
exports.createClassesBulk = handle((req, ctx) => classes.createClassesBulk(ctx, req.body), { created: true });
exports.updateClass = handle((req, ctx) => classes.updateClass(ctx, req.params.id, req.body));
exports.deleteClass = handle((req, ctx) => classes.deleteClass(ctx, req.params.id));
exports.classRoster = handle((req, ctx) => classes.classRoster(ctx, req.params.id));
exports.courseStatus = handle((req, ctx) => classes.courseStatus(ctx, req.params.id));
exports.enrollClass = handle((req, ctx) => classes.enrollClass(ctx, req.params.id));
exports.listSubjects = handle((req, ctx) => classes.listSubjects(ctx, req.params.id));
exports.createSubject = handle((req, ctx) => classes.createSubject(ctx, req.params.id, req.body), { created: true });
exports.updateSubject = handle((req, ctx) => classes.updateSubject(ctx, req.params.subjectId, req.body));
exports.deleteSubject = handle((req, ctx) => classes.deleteSubject(ctx, req.params.subjectId));
exports.listBellSchedules = handle((req, ctx) => classes.listBellSchedules(ctx));
exports.createBellSchedule = handle((req, ctx) => classes.saveBellSchedule(ctx, null, req.body), { created: true });
exports.updateBellSchedule = handle((req, ctx) => classes.saveBellSchedule(ctx, req.params.id, req.body));
exports.classTimetable = handle((req, ctx) => classes.classTimetable(ctx, req.params.id));
exports.teacherTimetable = handle((req, ctx) => classes.teacherTimetable(ctx, req.params.teacherId, req.query.academicYear));
exports.setSlot = handle((req, ctx) => classes.setSlot(ctx, req.params.id, req.body));
exports.clearSlot = handle((req, ctx) => classes.clearSlot(ctx, req.params.id, req.body));
exports.generate = handle((req, ctx) => classes.generateTimetable(ctx, req.body));
exports.coverNeeded = handle((req, ctx) => classes.coverNeeded(ctx, req.query));
exports.freeTeachers = handle((req, ctx) => classes.freeTeachers(ctx, req.query));
exports.assignSubstitute = handle((req, ctx) => classes.assignSubstitute(ctx, req.body), { created: true });
exports.removeSubstitute = handle((req, ctx) => classes.removeSubstitute(ctx, req.params.id));
exports.myTimetable = handle((req, ctx) => classes.myTimetable(ctx, req.query));
exports.listTeachers = handle((req, ctx) => classes.listTeachers(ctx));
