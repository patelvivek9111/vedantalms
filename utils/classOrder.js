/** Classes in school order: Nursery, LKG, UKG, then 1 to 12. Takes a class ("LKG") or a label ("LKG-A"). */
const EARLY = [/^(play|pre-?nursery)/i, /^nursery/i, /^(lkg|l\.?k\.?g|jr\.? ?kg|kg ?1)\b/i, /^(ukg|u\.?k\.?g|sr\.? ?kg|kg)\b/i];

function rank(value) {
  const i = EARLY.findIndex((re) => re.test(String(value || '').trim()));
  return i === -1 ? EARLY.length : i;
}

function compareClasses(a, b) {
  return rank(a) - rank(b) || String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
}

module.exports = { compareClasses };
