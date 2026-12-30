/**
 * Shared checks for form fields, and plain wording for the errors Mongoose raises.
 * Empty values always pass: a field that must be filled says so with `required`.
 */

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DAY_MS = 86400000;
const OLDEST = Date.UTC(1900, 0, 1);

const isEmail = (v) => !v || EMAIL_RX.test(String(v).trim());

/** 5 to 15 digits, written with the usual spaces, dashes, brackets, slashes and a leading +. */
function isPhone(v) {
  if (!v) return true;
  const s = String(v).trim();
  const digits = s.replace(/\D/g, '').length;
  return /^\+?[\d\s\-().,/]+$/.test(s) && digits >= 5 && digits <= 32;
}

/** "2026-27", "2026-2027" or a single year such as "2026". */
function isAcademicYear(v) {
  if (!v) return true;
  const m = /^(\d{4})(?:[-–/](\d{2}|\d{4}))?$/.exec(String(v).trim());
  if (!m) return false;
  if (!m[2]) return true;
  return Number(m[2]) % 100 === (Number(m[1]) + 1) % 100;
}

const timeOf = (v) => new Date(v).getTime();
/** A day's slack, because the server keeps UTC and India is ahead of it. */
const isPastDate = (v) => !v || (timeOf(v) >= OLDEST && timeOf(v) <= Date.now() + DAY_MS);
const isSaneDate = (v) => !v || (timeOf(v) >= OLDEST && timeOf(v) <= Date.UTC(2200, 0, 1));

const emailField = { validator: isEmail, message: 'Enter a valid email address' };
const phoneField = { validator: isPhone, message: 'Enter a valid phone number' };
const academicYearField = { validator: isAcademicYear, message: 'Write the academic year like 2026-27' };
const birthDateField = { validator: isPastDate, message: 'Date of birth must be a real date in the past' };
const dateField = { validator: isSaneDate, message: 'Check the date: the year looks wrong' };

const SMALL_WORDS = { dob: 'date of birth', udise: 'UDISE+', gst: 'GST' };

/** "applicant.firstName" becomes "First name". */
function fieldLabel(path) {
  const last = String(path || '')
    .split('.')
    .filter((p) => !/^\d+$/.test(p))
    .pop() || 'This field';
  const words = last
    .replace(/(?<=[a-z])(C|Cm|Kg)$/, '') // a unit, as in temperatureC
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .split(' ')
    .map((w) => SMALL_WORDS[w] || w)
    .join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function plainProblem(e, path) {
  const label = fieldLabel(e.path || path);
  const p = e.properties || {};
  switch (e.kind) {
    // A model that wrote its own sentence keeps it.
    case 'required':
      return /^Path `/.test(e.message) ? `${label} is required` : e.message;
    case 'maxlength':
      return /^Path `/.test(e.message) ? `${label} is too long (up to ${p.maxlength} characters)` : e.message;
    case 'minlength':
      return /^Path `/.test(e.message) ? `${label} is too short (at least ${p.minlength} characters)` : e.message;
    case 'min':
      return /^Path `/.test(e.message) ? `${label} must be ${p.min instanceof Date ? 'later' : `${p.min} or more`}` : e.message;
    case 'max':
      return /^Path `/.test(e.message) ? `${label} must be ${p.max instanceof Date ? 'earlier' : `${p.max} or less`}` : e.message;
    case 'enum':
      return / is not a valid enum value/.test(e.message) ? `Choose ${label.charAt(0).toLowerCase()}${label.slice(1)} from the list` : e.message;
    case 'Number':
      return `${label} must be a number`;
    case 'date':
    case 'Date':
      return `${label} is not a valid date`;
    default:
      if (e.name === 'CastError') return `${label} is not valid`;
      return e.message;
  }
}

/** One short sentence per wrong field, without model or path names. */
function plainValidationMessage(err) {
  if (!err) return 'Check the form and try again';
  if (err.name === 'CastError') return plainProblem(err, err.path);
  const problems = Object.entries(err.errors || {})
    // A list or sub-form repeats the message of the field inside it.
    .filter(([, e]) => e.name !== 'ValidationError')
    .map(([path, e]) => plainProblem(e, path));
  return [...new Set(problems)].join('. ') || err.message;
}

/** Office settings: a wrong school type would otherwise be saved as "mixed" without a word. */
function academicSettingsProblem({ institutionMode, defaultCreditHoursSchool, defaultCreditHoursCollege } = {}) {
  if (institutionMode != null && !['college', 'school', 'mixed'].includes(institutionMode)) return 'Choose school, college or mixed';
  for (const credits of [defaultCreditHoursSchool, defaultCreditHoursCollege]) {
    if (credits != null && !(Number(credits) >= 0 && Number(credits) <= 100)) return 'Credit hours must be from 0 to 100';
  }
  return '';
}

const isValidationProblem = (err) => err?.name === 'ValidationError' || err?.name === 'CastError';

module.exports = {
  isEmail,
  isPhone,
  isAcademicYear,
  isPastDate,
  isSaneDate,
  emailField,
  phoneField,
  academicYearField,
  birthDateField,
  dateField,
  plainValidationMessage,
  isValidationProblem,
  academicSettingsProblem,
};
