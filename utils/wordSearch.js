/**
 * Search by what people type: every word must match one of the fields, so "Asha Shah" finds
 * Asha although the first and last names are kept apart. Special characters are matched as typed.
 */
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const wordsOf = (text) => String(text || '').trim().slice(0, 120).split(/\s+/).filter(Boolean).slice(0, 6);

/** `fields` is a list of field names, or a function (rx, word) that returns conditions. Use the result as `$and`. */
function everyWord(text, fields) {
  return wordsOf(text).map((word) => {
    const rx = new RegExp(escapeRegex(word), 'i');
    return { $or: typeof fields === 'function' ? fields(rx, word) : fields.map((f) => ({ [f]: rx })) };
  });
}

/** "6-A" as a class and section, or null. */
function classAndSection(word) {
  const m = String(word).match(/^([A-Za-z0-9]+)[-/]([A-Za-z0-9]+)$/);
  return m && { classLevel: new RegExp(`^${m[1]}$`, 'i'), section: new RegExp(`^${m[2]}$`, 'i') };
}

module.exports = { everyWord, classAndSection, wordsOf, escapeRegex };
