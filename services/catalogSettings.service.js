/**
 * How one institution runs its course catalog: how students join, whether they see
 * only courses for their own class, and the subject list. The institution type gives
 * the starting point; the Office can change it, and can change joining per course.
 */
const SystemSettings = require('../models/systemSettings.model');
const StudentRecord = require('../models/sis/studentRecord.model');
const { getInstitutionMode } = require('./tenancy/institutionMode.service');
const { listClassLevels } = require('./sis/classes.service');

const JOINING = ['direct', 'approval', 'office'];
/** Levels a college course can have. Any other level on a course is a school class. */
const COLLEGE_LEVELS = ['Undergraduate', 'Postgraduate', 'Diploma', 'Certificate'];

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Trimmed, no blanks, no repeats in another letter case. */
function cleanList(values, maxLength = 80) {
  const out = [];
  for (const raw of Array.isArray(values) ? values : []) {
    const value = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, maxLength);
    if (value && !out.some((v) => same(v, value))) out.push(value);
  }
  return out;
}

async function getCatalogSettings(rootAccountId) {
  const [mode, settings] = await Promise.all([
    getInstitutionMode(rootAccountId),
    rootAccountId ? SystemSettings.findOne({ rootAccountId }).select('academic.catalog').lean() : null,
  ]);
  const saved = settings?.academic?.catalog || {};
  return {
    mode,
    joining: JOINING.includes(saved.joining) ? saved.joining : mode === 'school' ? 'approval' : 'direct',
    // Colleges don't place students in classes, so there is nothing to match on.
    ownClassOnly: mode === 'college' ? false : saved.ownClassOnly ?? mode === 'school',
    subjects: saved.subjects || [],
  };
}

async function saveCatalogSettings(rootAccountId, patch) {
  const settings = await SystemSettings.getSettings(rootAccountId);
  const next = {};
  if (JOINING.includes(patch.joining)) next['academic.catalog.joining'] = patch.joining;
  if (typeof patch.ownClassOnly === 'boolean') next['academic.catalog.ownClassOnly'] = patch.ownClassOnly;
  if (Array.isArray(patch.subjects)) {
    next['academic.catalog.subjects'] = cleanList(patch.subjects).sort((a, b) => a.localeCompare(b));
  }
  if (Object.keys(next).length) await SystemSettings.updateOne({ _id: settings._id }, { $set: next });
  return getCatalogSettings(rootAccountId);
}

/** Classes and levels a course can be marked for. */
async function levelOptions(rootAccountId, mode) {
  const classes = mode === 'college' || !rootAccountId ? [] : await listClassLevels({ tenantId: rootAccountId });
  return mode === 'school' ? classes : [...classes, ...COLLEGE_LEVELS];
}

/** The school classes a course is for; empty when it is open to every class. */
const classesOf = (course) => (course.catalog?.levels || []).filter((level) => !COLLEGE_LEVELS.some((l) => same(l, level)));

/** The class a student is placed in, or '' when they have none. */
async function classOfStudent(userId, rootAccountId) {
  const record = await StudentRecord.findOne({ rootAccountId, userId, status: 'enrolled' }).select('classLevel').lean();
  return String(record?.classLevel || '').trim();
}

/**
 * Checks and tidies the catalog fields a course is saved with. The subject must come from
 * the institution's list when it has one, unless the course already had it.
 * Returns an error message, or null; changes `catalog` in place.
 */
async function tidyCourseCatalog(catalog, rootAccountId, { before = null, mayChangeJoining = false } = {}) {
  if (catalog.levels !== undefined) catalog.levels = cleanList(catalog.levels);
  if (!mayChangeJoining || !['', ...JOINING].includes(catalog.joining)) {
    delete catalog.joining;
    if (before?.joining) catalog.joining = before.joining;
  }
  if (catalog.subject === undefined) return null;
  catalog.subject = String(catalog.subject || '').trim().replace(/\s+/g, ' ');
  if (!catalog.subject) return null;
  const { subjects } = await getCatalogSettings(rootAccountId);
  const listed = subjects.find((s) => same(s, catalog.subject));
  if (listed) catalog.subject = listed;
  else if (subjects.length && !same(catalog.subject, before?.subject)) {
    return `"${catalog.subject}" is not on your subject list. Choose a subject from the list, or ask the office to add it.`;
  }
  return null;
}

module.exports = {
  JOINING,
  same,
  getCatalogSettings,
  saveCatalogSettings,
  levelOptions,
  classesOf,
  classOfStudent,
  tidyCourseCatalog,
};
