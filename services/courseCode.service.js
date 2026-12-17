/**
 * A short course code for courses created without one, unique within the school,
 * so Office lists, searches and spreadsheets always have something to show.
 * "Maths 9A" → MATH9A, "Introduction to Computer Science" → ICS, a second "Maths 9A" → MATH9A-2.
 */
const Course = require('../models/course.model');

const STOP = new Set(['class', 'the', 'of', 'and', 'for', 'to', 'in', 'a', 'an', 'grade', 'std', 'standard', 'section', 'course']);

function baseCode(title) {
  const tokens = String(title || '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const numeric = tokens.filter((t) => /\d/.test(t)).map((t) => t.toUpperCase());
  const words = tokens.filter((t) => !/\d/.test(t) && !STOP.has(t.toLowerCase()));
  let letters;
  if (words.length >= 3) letters = words.slice(0, 4).map((w) => w[0]).join('');
  else if (words.length) letters = words[0].slice(0, 4);
  else letters = 'CRS';
  return `${letters.toUpperCase()}${numeric.join('')}`.slice(0, 12);
}

async function suggestCourseCode(title, rootAccountId) {
  const base = baseCode(title);
  for (let n = 1; n <= 200; n += 1) {
    const code = n === 1 ? base : `${base}-${n}`;
    const filter = { 'catalog.courseCode': code };
    if (rootAccountId) filter.rootAccountId = rootAccountId;
    // eslint-disable-next-line no-await-in-loop
    if (!(await Course.exists(filter))) return code;
  }
  return `${base}-${Date.now().toString(36).toUpperCase()}`;
}

module.exports = { baseCode, suggestCourseCode };
