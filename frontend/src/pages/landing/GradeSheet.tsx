import React from 'react';

/*
 * Sample gradebook for the top of the landing page. Totals are out of 100 and add up;
 * Meera's total before the lab report is 66 of 75 (88%), and 90 of 100 after it.
 */
const COLUMNS = [
  { name: 'Cells quiz', outOf: 20 },
  { name: 'Field notes', outOf: 5 },
  { name: 'Unit test', outOf: 50 },
  { name: 'Lab report', outOf: 25 },
] as const;

const ROWS = [
  { student: 'Aarav Shah', marks: [17, 4, 41, 21] },
  { student: 'Diya Nair', marks: [19, 5, 44, 23] },
  { student: 'Meera Joshi', marks: [18, 5, 43, 24] },
  { student: 'Ishaan Rao', marks: [14, 3, 36, 20] },
  { student: 'Kabir Khan', marks: [16, 4, 38, 19] },
] as const;

const FOCUS_STUDENT = 'Meera Joshi';
const LAB = COLUMNS.length - 1;

const total = (marks: readonly number[]) => marks.reduce((sum, mark) => sum + mark, 0);

/** Two values in the same place. The page rests on `after`; the entrance animation starts from `before`. */
function Swap({ before, after }: { before: string; after: string }) {
  return (
    <span className="inline-grid items-baseline justify-items-end align-baseline">
      <span data-grade="before" aria-hidden className="col-start-1 row-start-1 opacity-0">
        {before}
      </span>
      <span data-grade="after" className="col-start-1 row-start-1">
        {after}
      </span>
    </span>
  );
}

export function GradeSheet() {
  const cell = 'px-3 py-3 text-right tabular-nums sm:px-5';
  return (
    <figure className="overflow-hidden rounded-t-lg bg-ms-page text-ms-ink">
      <div className="grid lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 pb-4">
          <p className="px-5 pb-3 pt-5 text-[19px] font-semibold sm:px-7 sm:pt-6">Science, Class 9: gradebook</p>
          <table className="w-full border-collapse text-[16px] sm:text-[17px]">
            <thead>
              <tr className="border-b border-ms-line align-bottom text-[15px] text-ms-muted">
                <th scope="col" className="py-2.5 pl-5 pr-2 text-left font-medium sm:pl-7">
                  Student
                </th>
                {COLUMNS.map(({ name, outOf }, i) => (
                  <th
                    key={name}
                    scope="col"
                    className={`px-3 py-2.5 text-right font-medium sm:px-5 ${i === LAB ? '' : 'hidden sm:table-cell'}`}
                  >
                    {name} <span className="whitespace-nowrap">/ {outOf}</span>
                  </th>
                ))}
                <th scope="col" className="py-2.5 pl-3 pr-5 text-right font-medium sm:pr-7">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(({ student, marks }) => {
                const focused = student === FOCUS_STUDENT;
                return (
                  <tr key={student} className="border-b border-ms-line/70 last:border-0">
                    <th scope="row" className="whitespace-nowrap py-3 pl-5 pr-2 text-left font-medium sm:pl-7">
                      {student}
                    </th>
                    {marks.map((mark, i) => {
                      const entered = focused && i === LAB;
                      return (
                        <td
                          key={COLUMNS[i].name}
                          className={`${cell} ${i === LAB ? '' : 'hidden sm:table-cell'} ${
                            entered ? 'bg-ms-gilt-soft font-semibold shadow-[inset_0_0_0_2px_rgb(var(--ms-gilt))]' : ''
                          }`}
                        >
                          {entered ? <Swap before={'\u00a0'} after={String(mark)} /> : mark}
                        </td>
                      );
                    })}
                    <td className="py-3 pl-3 pr-5 text-right font-semibold tabular-nums sm:pr-7">
                      {focused ? <Swap before="88%" after={`${total(marks)}%`} /> : `${total(marks)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col bg-ms-sunk px-5 py-5 sm:px-7 sm:py-6">
          <p className="text-[19px] font-semibold">What Meera sees</p>
          <p className="ms-display mt-5 text-[84px] tabular-nums">
            <Swap before="88%" after="90%" />
          </p>
          <p className="mt-1 text-[16px] text-ms-muted">Science, so far this term</p>
          <dl className="mt-6 text-[16px] lg:mt-auto">
            <div className="flex justify-between gap-4 py-1.5">
              <dt>Unit test</dt>
              <dd className="tabular-nums">43 / 50</dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5 font-semibold">
              <dt>Lab report</dt>
              <dd className="tabular-nums">
                <Swap before="Not graded" after="24 / 25" />
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <figcaption className="border-t border-ms-line px-5 py-3 text-[15px] text-ms-muted sm:px-7">
        Sample class. Names and marks are made up.
      </figcaption>
    </figure>
  );
}
