/** Classes in school order: Nursery, LKG, UKG, then 1 to 12. Same rule as utils/classOrder.js on the server. */
const EARLY = [/^(play|pre-?nursery)/i, /^nursery/i, /^(lkg|l\.?k\.?g|jr\.? ?kg|kg ?1)\b/i, /^(ukg|u\.?k\.?g|sr\.? ?kg|kg)\b/i];

function rank(value: string) {
  const i = EARLY.findIndex((re) => re.test(value.trim()));
  return i === -1 ? EARLY.length : i;
}

export function compareClasses(a: string, b: string) {
  return rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true });
}
