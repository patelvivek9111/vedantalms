const fs = require('fs');
const { plainValidationMessage } = require('../utils/fieldChecks');
const w = require('../services/sis/welfare.service');
const { streamAssetToResponse } = require('./file.controller');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function fail(req, res, err) {
  const status = err.status || err.statusCode;
  if (status) return res.status(status).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
  console.error('Welfare request failed:', req.originalUrl, err.message);
  return res.status(500).json({ success: false, message: 'Something went wrong' });
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      res.status(created ? 201 : 200).json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      // Uploads that were turned away must not stay in the upload folder.
      for (const f of req.files || []) if (f.path) fs.unlink(f.path, () => {});
      fail(req, res, err);
    }
  };
}

function stream(fn) {
  return async (req, res) => {
    try {
      const asset = await fn(req, ctxFrom(req));
      res.setHeader('Cache-Control', 'private, no-store');
      await streamAssetToResponse(req, res, asset, { download: false, allowRedirect: false });
    } catch (err) {
      if (!res.headersSent) fail(req, res, err);
    }
  };
}

/** With files the report comes as form data, with its fields as JSON in `report`. */
function reportBody(req) {
  if (typeof req.body?.report !== 'string') return req.body;
  try {
    return JSON.parse(req.body.report) || {};
  } catch {
    throw Object.assign(new Error('The report could not be read'), { status: 400 });
  }
}

exports.me = handle((req, ctx) => w.myAccess(ctx));
exports.findStudents = handle((req, ctx) => w.findStudents(ctx, req.query));
exports.pickerClasses = handle((req, ctx) => w.listPickerClasses(ctx));
exports.classStudents = handle((req, ctx) => w.listClassStudents(ctx, req.params.classGroupId));
exports.staff = handle((req, ctx) => w.welfareStaff(ctx));
exports.saveStaff = handle((req, ctx) => w.saveWelfareStaff(ctx, req.body));
exports.incidents = handle((req, ctx) => w.listIncidents(ctx, req.query));
exports.createIncident = handle((req, ctx) => w.createIncident(ctx, reportBody(req), req.files || []), { created: true });
exports.incidentFile = stream((req, ctx) => w.incidentFile(ctx, req.params.id, req.params.fileId));
exports.updateIncident = handle((req, ctx) => w.updateIncident(ctx, req.params.id, req.body));
exports.conduct = handle((req, ctx) => w.conductSummary(ctx, req.params.studentId));
exports.notes = handle((req, ctx) => w.listNotes(ctx, req.params.studentId));
exports.createNote = handle((req, ctx) => w.createNote(ctx, req.params.studentId, req.body), { created: true });
exports.updateNote = handle((req, ctx) => w.updateNote(ctx, req.params.id, req.body));
exports.caseload = handle((req, ctx) => w.caseload(ctx));
exports.visits = handle((req, ctx) => w.listVisits(ctx, req.query));
exports.healthCard = handle((req, ctx) => w.healthCard(ctx, req.params.studentId));
exports.recordVisit = handle((req, ctx) => w.recordVisit(ctx, req.body), { created: true });
exports.earlyWarning = handle((req, ctx) => w.earlyWarning(ctx, req.query));
exports.parentConduct = handle((req, ctx) => w.parentConduct(ctx, req.params.studentId));
exports.parentIncidentFile = stream((req, ctx) => w.parentIncidentFile(ctx, req.params.studentId, req.params.incidentId, req.params.fileId));
exports.parentAcknowledge = handle((req, ctx) => w.parentAcknowledge(ctx, req.params.studentId, req.params.incidentId));
