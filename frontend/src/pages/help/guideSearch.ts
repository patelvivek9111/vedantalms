import { GUIDES, type Audience, type Guide } from './guides';

const STOP = new Set(
  'a an and are at be but by can could do does doing dont for from get have how i if in into is isnt it its me my not of on or our please so that the their there this to unable us was we what when where which who why will with wont you your'.split(' ')
);

/** Words people use for the same thing. Both sides are matched. */
const SAME: Record<string, string[]> = {
  cant: ['cannot'],
  login: ['sign'],
  log: ['sign'],
  signin: ['sign'],
  logout: ['sign'],
  homework: ['assignment'],
  marks: ['grade'],
  mark: ['grade'],
  score: ['grade'],
  test: ['quiz'],
  exam: ['quiz'],
  kid: ['child'],
  son: ['child'],
  daughter: ['child'],
  mom: ['parent'],
  mum: ['parent'],
  dad: ['parent'],
  guardian: ['parent'],
  enroll: ['enrol', 'join'],
  photo: ['picture'],
  mobile: ['phone'],
  tc: ['transfer', 'certificate'],
  pay: ['payment', 'fee'],
  mail: ['email'],
  notice: ['circular'],
};

const words = (value: string): string[] =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .split(/[^a-z0-9\u0900-\u0dff]+/)
    .filter(Boolean);

/** True when two words differ by one typed letter: missing, extra, wrong or swapped. */
export function oneTypoApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    return (
      a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function wordScore(term: string, candidate: string): number {
  if (candidate === term) return 1;
  // "grades" and "grad" should both find "grade".
  if (term.length >= 3 && candidate.startsWith(term)) return 0.8;
  if (candidate.length >= 4 && term.startsWith(candidate) && term.length - candidate.length <= 3) return 0.7;
  if (term.length >= 5 && oneTypoApart(term, candidate)) return 0.5;
  return 0;
}

type Entry = { guide: Guide; fields: { weight: number; words: string[] }[] };

const plain = (text: string) => text.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

const INDEX: Entry[] = GUIDES.map((guide) => ({
  guide,
  fields: [
    { weight: 8, words: words(guide.title) },
    { weight: 5, words: words(guide.keywords) },
    { weight: 4, words: words(guide.summary) },
    {
      weight: 1,
      words: Array.from(
        new Set(
          words(
            guide.sections
              .flatMap((s) => [s.heading ?? '', ...(s.text ?? []), ...(s.steps ?? []), ...(s.points ?? [])])
              .map(plain)
              .join(' ')
          )
        )
      ),
    },
  ],
}));

function termScore(entry: Entry, term: string): number {
  let best = 0;
  for (const field of entry.fields) {
    for (const candidate of field.words) {
      best = Math.max(best, wordScore(term, candidate) * field.weight);
    }
  }
  return best;
}

/** Best guides for what someone typed. A little extra weight goes to guides for their own role. */
export function searchGuides(query: string, audience: Audience | null = null, limit = 8): Guide[] {
  const typed = words(query);
  const useful = typed.filter((w) => !STOP.has(w));
  const terms = useful.length > 0 ? useful : typed;
  if (terms.length === 0) return [];

  return INDEX.map((entry) => {
    const scores = terms.map((term) =>
      Math.max(termScore(entry, term), ...(SAME[term] ?? []).map((other) => termScore(entry, other) * 0.9))
    );
    const matched = scores.filter((s) => s > 0).length;
    let score = scores.reduce((sum, s) => sum + s, 0) * (matched / terms.length);
    if (score > 0 && audience && entry.guide.audience.includes(audience)) score *= 1.25;
    else if (score > 0 && audience && entry.guide.audience.length > 0) score *= 0.75;
    return { guide: entry.guide, score, matched };
  })
    // One word in the middle of a guide is not enough when several words were typed.
    .filter((r) => r.score >= 1 && r.matched * 2 >= terms.length)
    .sort((a, b) => b.score - a.score)
    // Weak matches only distract when there is a clear answer.
    .filter((r, _i, all) => r.score >= all[0].score * 0.4)
    .slice(0, limit)
    .map((r) => r.guide);
}
