/**
 * Indian payroll rules as pure functions (all money in paise, rounded to whole rupees
 * as payroll software does). Checked against the rules in force in December 2026:
 *
 * - EPF: wage ceiling ₹25,000 a month from 17 Sep 2026 (S.O. 5109(E)); 12% employee and 12%
 *   employer, of which 8.33% goes to the pension fund (EPS) on pension wages capped at
 *   ₹15,000 unless EPFO revises the pension scheme; EDLI 0.5% and admin 0.5% paid by the employer.
 * - ESI: covers employees whose monthly wages are at most ₹21,000; 0.75% employee and 3.25%
 *   employer; no employee share when the average daily wage is ₹176 or less.
 * - Professional tax: set per state as slabs. Presets below; the accountant must check them.
 * - TDS on salary: new regime (default) for tax year 2026-27: nil to ₹4 lakh, then 5% steps
 *   to 30% above ₹24 lakh; standard deduction ₹75,000; no tax up to ₹12 lakh (rebate up to
 *   ₹60,000, with marginal relief just above); 4% cess. Old regime: 2.5/5/10 lakh slabs at
 *   5/20/30%, standard deduction ₹50,000, rebate up to ₹12,500 to ₹5 lakh.
 */

const rupee = (paise) => Math.round(paise / 100) * 100;
const rupeeUp = (paise) => Math.ceil(paise / 100) * 100;
const pct = (base, rate) => (base * rate) / 100;

function pf(pfWages, s) {
  if (!s.enabled) return { pfWages: 0, epsWages: 0, pfEmployee: 0, pfEmployer: 0, epsEmployer: 0, edli: 0, pfAdmin: 0 };
  const base = s.capAtCeiling ? Math.min(pfWages, s.wageCeiling) : pfWages;
  const epsWages = Math.min(pfWages, s.epsCeiling);
  const pfEmployee = rupee(pct(base, s.employeeRate));
  const employerTotal = rupee(pct(base, s.employerRate));
  const epsEmployer = Math.min(employerTotal, rupee(pct(epsWages, s.epsRate)));
  return { pfWages: base, epsWages, pfEmployee, pfEmployer: employerTotal - epsEmployer, epsEmployer, edli: rupee(pct(Math.min(pfWages, s.epsCeiling), s.edliRate)), pfAdmin: rupee(pct(base, s.adminRate)) };
}

/** `fullMonthWages` decides coverage (rate of wages); `earned` is what this month's contribution is on. */
function esi(fullMonthWages, earned, paidDays, s) {
  if (!s.enabled || fullMonthWages > s.wageLimit || earned <= 0) return { esiWages: 0, esiEmployee: 0, esiEmployer: 0 };
  const daily = paidDays > 0 ? earned / paidDays : 0;
  return { esiWages: earned, esiEmployee: daily <= s.lowWageDaily ? 0 : rupeeUp(pct(earned, s.employeeRate)), esiEmployer: rupeeUp(pct(earned, s.employerRate)) };
}

/** Slabs are sorted by upTo (paise, inclusive); the last one has upTo null (no top). */
function pt(gross, month, gender, s) {
  const list = gender === 'female' && s.womenSlabs && s.womenSlabs.length ? s.womenSlabs : s.slabs || [];
  if (!list.length) return 0;
  const slab = list.find((x) => x.upTo === null || x.upTo === undefined || gross <= x.upTo) || list[list.length - 1];
  const feb = /-02$/.test(month);
  return feb && slab.febAmount !== null && slab.febAmount !== undefined ? slab.febAmount : slab.amount;
}

const L = 100000 * 100; // one lakh in paise
const NEW_SLABS = [
  [4 * L, 0],
  [8 * L, 5],
  [12 * L, 10],
  [16 * L, 15],
  [20 * L, 20],
  [24 * L, 25],
  [Infinity, 30],
];
const OLD_SLABS = [
  [2.5 * L, 0],
  [5 * L, 5],
  [10 * L, 20],
  [Infinity, 30],
];
function slabTax(income, slabs) {
  let tax = 0;
  let prev = 0;
  for (const [top, rate] of slabs) {
    if (income <= prev) break;
    tax += pct(Math.min(income, top) - prev, rate);
    prev = top;
  }
  return tax;
}
function surcharge(income, tax, regime) {
  const rate = income > 500 * L ? (regime === 'new' ? 25 : 37) : income > 200 * L ? 25 : income > 100 * L ? 15 : income > 50 * L ? 10 : 0;
  return pct(tax, rate);
}

/** Yearly tax on salary for one person, after the standard deduction and (old regime) declared deductions. */
function annualTax(annualGross, { regime = 'new', declaredDeductions = 0, employeePfYear = 0 } = {}) {
  const std = regime === 'new' ? 75000 * 100 : 50000 * 100;
  const deductions = regime === 'old' ? Math.min(150000 * 100, employeePfYear) + declaredDeductions : 0;
  const taxable = Math.max(0, annualGross - std - deductions);
  let tax = slabTax(taxable, regime === 'new' ? NEW_SLABS : OLD_SLABS);
  const rebateTop = regime === 'new' ? 12 * L : 5 * L;
  if (taxable <= rebateTop) tax = 0;
  else if (regime === 'new') tax = Math.min(tax, taxable - rebateTop); // marginal relief just above ₹12 lakh
  tax += surcharge(taxable, tax, regime);
  tax = rupee(tax * 1.04);
  return { taxable, tax };
}

/** State presets (monthly gross, paise). Check with the school's CA: states change these. */
const PT_PRESETS = {
  none: { slabs: [], womenSlabs: [] },
  maharashtra: {
    slabs: [
      { upTo: 750000, amount: 0 },
      { upTo: 1000000, amount: 17500 },
      { upTo: null, amount: 20000, febAmount: 30000 },
    ],
    womenSlabs: [
      { upTo: 2500000, amount: 0 },
      { upTo: null, amount: 20000, febAmount: 30000 },
    ],
  },
  karnataka: { slabs: [{ upTo: 2499999, amount: 0 }, { upTo: null, amount: 20000, febAmount: 30000 }], womenSlabs: [] },
  gujarat: { slabs: [{ upTo: 1199999, amount: 0 }, { upTo: null, amount: 20000 }], womenSlabs: [] },
  telangana: { slabs: [{ upTo: 1500000, amount: 0 }, { upTo: 2000000, amount: 15000 }, { upTo: null, amount: 20000 }], womenSlabs: [] },
  andhra_pradesh: { slabs: [{ upTo: 1500000, amount: 0 }, { upTo: 2000000, amount: 15000 }, { upTo: null, amount: 20000 }], womenSlabs: [] },
  west_bengal: { slabs: [{ upTo: 1000000, amount: 0 }, { upTo: 1500000, amount: 11000 }, { upTo: 2500000, amount: 13000 }, { upTo: 4000000, amount: 15000 }, { upTo: null, amount: 20000 }], womenSlabs: [] },
};

module.exports = { pf, esi, pt, annualTax, slabTax, PT_PRESETS, rupee, NEW_SLABS, OLD_SLABS };
