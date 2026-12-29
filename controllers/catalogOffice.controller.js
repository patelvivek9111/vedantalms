/** The Office's Course catalog screen: what is listed, what is hidden and why, and the rules. */
const mongoose = require('mongoose');
const Course = require('../models/course.model');
const { permissionRole } = require('../utils/roles');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');
const { buildAccountScopeFilter } = require('../services/registrar/studentScope.service');
const { recordAuditEvent } = require('../services/academicAudit.service');
const { describeForOffice } = require('../services/courseJoin.service');
const {
  JOINING,
  same,
  getCatalogSettings,
  saveCatalogSettings,
  levelOptions,
  tidyCourseCatalog,
} = require('../services/catalogSettings.service');

const FIELDS =
  'title instructor catalog published operationalStatus students academicTermId sectionId offeringId rootAccountId accountId';
const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res, rootAccountIdFromRequest(req) || req.user.rootAccountId);
  } catch (err) {
    console.error('Catalog office error:', err);
    bad(res, 'Something went wrong. Try again.', 500);
  }
};

const audit = (req, tenantId, entityType, entityId, action, before, after) =>
  recordAuditEvent({
    actorId: req.user._id,
    entityType,
    entityId,
    action,
    before,
    after,
    ip: req.ip,
    requestId: req.requestId,
    rootAccountId: tenantId,
  });

async function optionsFor(tenantId) {
  const settings = await getCatalogSettings(tenantId);
  return { ...settings, levels: await levelOptions(tenantId, settings.mode) };
}

/** Joining rule, subjects and classes, for the course form and the Office screen. */
exports.options = handle(async (req, res, tenantId) => {
  res.json({ success: true, data: await optionsFor(tenantId) });
});

const loadCourses = (filter) => Course.find(filter).select(FIELDS).populate('instructor', 'firstName lastName').lean();

exports.listCourses = handle(async (req, res) => {
  const { filter } = await buildAccountScopeFilter(req, { operationalStatus: { $ne: 'archived' } });
  const rows = await describeForOffice(await loadCourses(filter));
  rows.sort((a, b) => a.title.localeCompare(b.title));
  res.json({ success: true, data: rows });
});

exports.updateCourse = handle(async (req, res, tenantId) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Course not found', 404);
  const { filter } = await buildAccountScopeFilter(req, { _id: req.params.id });
  const course = await Course.findOne(filter).select('catalog rootAccountId').lean();
  if (!course) return bad(res, 'Course not found', 404);

  const { isPublic, subject, levels, joining } = req.body || {};
  const patch = {};
  if (typeof isPublic === 'boolean') patch.isPublic = isPublic;
  if (subject !== undefined) patch.subject = subject;
  if (Array.isArray(levels)) patch.levels = levels;
  if (joining !== undefined) {
    if (!['', ...JOINING].includes(joining)) return bad(res, 'Choose how students join');
    patch.joining = joining;
  }
  if (!Object.keys(patch).length) return bad(res, 'Nothing to change');
  const problem = await tidyCourseCatalog(patch, tenantId, { before: course.catalog, mayChangeJoining: true });
  if (problem) return bad(res, problem);

  const set = Object.fromEntries(Object.entries(patch).map(([key, value]) => [`catalog.${key}`, value]));
  await Course.updateOne(filter, { $set: set }, { runValidators: true });
  const before = Object.fromEntries(Object.keys(patch).map((key) => [key, course.catalog?.[key] ?? null]));
  await audit(req, tenantId, 'course', course._id, 'registrar.catalog.course_updated', before, patch);
  const [row] = await describeForOffice(await loadCourses({ _id: course._id }));
  res.json({ success: true, data: row });
});

const mayChangeRules = (req) => ['admin', 'registrar', 'platform_admin'].includes(permissionRole(req.user));

exports.updateSettings = handle(async (req, res, tenantId) => {
  if (!mayChangeRules(req)) return bad(res, 'Only a school admin or office staff can change the catalog rules', 403);
  const { joining, ownClassOnly, subjects } = req.body || {};
  if (joining !== undefined && !JOINING.includes(joining)) return bad(res, 'Choose how students join');
  if (Array.isArray(subjects) && subjects.length > 300) return bad(res, 'The subject list can hold up to 300 subjects');
  const before = await getCatalogSettings(tenantId);
  const after = await saveCatalogSettings(tenantId, { joining, ownClassOnly, subjects });
  await audit(req, tenantId, 'institution', tenantId, 'registrar.catalog.settings_updated', before, after);
  res.json({ success: true, data: await optionsFor(tenantId) });
});

/** Move every course with one spelling of a subject to a subject on the list. */
exports.moveSubject = handle(async (req, res, tenantId) => {
  if (!mayChangeRules(req)) return bad(res, 'Only a school admin or office staff can change subjects', 403);
  const from = String(req.body?.from || '').trim();
  const { subjects } = await getCatalogSettings(tenantId);
  const to = subjects.find((s) => same(s, req.body?.to));
  if (!from || !to) return bad(res, 'Choose a subject from the list');
  const courses = await Course.find({ rootAccountId: tenantId, 'catalog.subject': { $nin: ['', null, to] } })
    .select('catalog.subject')
    .lean();
  const ids = courses.filter((c) => same(c.catalog.subject, from)).map((c) => c._id);
  await Course.updateMany({ _id: { $in: ids } }, { $set: { 'catalog.subject': to } });
  await audit(req, tenantId, 'institution', tenantId, 'registrar.catalog.subject_moved', { subject: from }, { subject: to, courses: ids.map(String) });
  res.json({ success: true, data: { moved: ids.length } });
});
