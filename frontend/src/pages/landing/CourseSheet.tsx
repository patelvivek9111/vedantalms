import React from 'react';

/*
 * Sample course for the top of the landing page: a student hands in an assignment and it reaches
 * the teacher. Written to fit both schools and colleges, so no class levels or year names.
 */
const ITEMS = [
  { title: 'Tables, keys and relationships', kind: 'Page', status: '' },
  { title: 'Joining two tables', kind: 'Video', status: '' },
  { title: 'Design a library database', kind: 'Assignment', status: 'Submitted', before: 'Due Friday' },
  { title: 'Compare your designs', kind: 'Discussion', status: '12 replies' },
  { title: 'Database project', kind: 'Group assignment', status: 'Due 14 March' },
] as const;

/** Two values in the same place. The page rests on `after`; the entrance animation starts from `before`. */
function Swap({ before, after, align = 'end' }: { before: string; after: string; align?: 'start' | 'end' }) {
  return (
    <span
      className={`inline-grid items-baseline align-baseline ${align === 'end' ? 'justify-items-end' : 'justify-items-start'}`}
    >
      <span data-swap="before" aria-hidden className="col-start-1 row-start-1 opacity-0">
        {before}
      </span>
      <span data-swap="after" className="col-start-1 row-start-1">
        {after}
      </span>
    </span>
  );
}

export function CourseSheet() {
  return (
    <figure className="overflow-hidden rounded-t-lg bg-ms-page text-ms-ink">
      <div className="grid lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 pb-4">
          <p className="px-5 pb-4 pt-5 text-[19px] font-semibold sm:px-7 sm:pt-6">
            Computer Science: Databases
          </p>
          <ul className="border-t border-ms-line text-[16px] sm:text-[17px]">
            {ITEMS.map((item) => {
              const submitted = 'before' in item;
              return (
                <li
                  key={item.title}
                  className="grid grid-cols-[1fr_auto] items-stretch border-b border-ms-line/70 last:border-0 sm:grid-cols-[1fr_11rem_11rem]"
                >
                  <span className="py-3 pl-5 pr-3 font-medium sm:pl-7">
                    {item.title}
                    <span className="block text-[15px] font-normal text-ms-muted sm:hidden">{item.kind}</span>
                  </span>
                  <span className="hidden py-3 text-ms-muted sm:block">{item.kind}</span>
                  <span
                    className={`flex items-center justify-end py-3 pl-4 pr-5 text-right tabular-nums sm:pr-7 ${
                      submitted
                        ? 'bg-ms-gilt-soft font-semibold shadow-[inset_0_0_0_2px_rgb(var(--ms-gilt))]'
                        : 'text-ms-muted'
                    }`}
                  >
                    {submitted ? <Swap before={item.before} after={item.status} /> : item.status}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex flex-col bg-ms-sunk px-5 py-5 sm:px-7 sm:py-6">
          <p className="text-[19px] font-semibold">What the teacher sees</p>
          <p className="ms-display mt-5 text-[84px] tabular-nums">
            <Swap before="23" after="24" align="start" />
          </p>
          <p className="mt-1 text-[16px] text-ms-muted">to grade in Design a library database</p>
          <dl className="mt-6 text-[16px] lg:mt-auto">
            <div className="flex justify-between gap-4 py-1.5">
              <dt>Students</dt>
              <dd className="tabular-nums">30</dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5 font-semibold">
              <dt>Still to submit</dt>
              <dd className="tabular-nums">
                <Swap before="7" after="6" />
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <figcaption className="border-t border-ms-line px-5 py-3 text-[15px] text-ms-muted sm:px-7">
        Sample course.
      </figcaption>
    </figure>
  );
}
