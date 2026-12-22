import React from 'react';

const frame = 'overflow-hidden border border-ms-line bg-ms-page text-ms-ink';

/** Same course and counts as CourseSheet. */
const TODO = [
  { task: 'Design a library database', course: 'Computer Science', status: '24 to grade' },
  { task: 'Read a budget', course: 'Economics', status: '9 to grade' },
  { task: 'Enrollment request', course: 'Computer Science', status: 'Kabir Khan' },
  { task: 'Enrollment request', course: 'Economics', status: 'Diya Nair' },
] as const;

export function TeacherTodoSample() {
  return (
    <figure className={`${frame} flex h-full flex-col rounded-lg`}>
      <p className="px-5 pb-3 pt-5 text-[19px] font-semibold sm:px-7 sm:pt-6">To do</p>
      <ul className="flex-1 border-t border-ms-line">
        {TODO.map(({ task, course, status }) => (
          <li
            key={task + course}
            className="flex items-center justify-between gap-4 border-b border-ms-line/70 px-5 py-3.5 last:border-0 sm:px-7"
          >
            <span className="text-[17px] font-medium leading-snug">
              {task}
              <span className="block text-[15px] font-normal text-ms-muted">{course}</span>
            </span>
            <span className="shrink-0 text-right text-[16px] font-semibold tabular-nums">{status}</span>
          </li>
        ))}
      </ul>
      <figcaption className="border-t border-ms-line px-5 py-3 text-[15px] text-ms-muted sm:px-7">
        Sample list.
      </figcaption>
    </figure>
  );
}

const SECTIONS = ['Home', 'Modules', 'Discussions', 'Grades'] as const;
const MODULES = ['Tables, keys and relationships', 'Joining two tables', 'Design a library database'] as const;

function ModuleRows({ className }: { className: string }) {
  return (
    <ul>
      {MODULES.map((title) => (
        <li key={title} className={`border-t border-ms-line/70 leading-snug ${className}`}>
          {title}
        </li>
      ))}
    </ul>
  );
}

/** One course page, as a computer and a phone show it. */
export function SameOnEveryScreenSample() {
  return (
    <figure
      role="img"
      aria-label="Sample course page with the same modules on a computer and on a phone"
      className="relative h-full min-h-[490px] sm:min-h-[350px]"
    >
      <div className={`${frame} absolute left-0 right-[12%] top-0 bottom-[215px] rounded-lg sm:bottom-14`}>
        <p className="border-b border-ms-line px-5 py-4 text-[17px] font-semibold">Computer Science</p>
        <div className="grid h-full grid-cols-[7.5rem_1fr] sm:grid-cols-[9rem_1fr]">
          <ul className="space-y-3 bg-ms-sunk px-5 py-4 text-[15px]">
            {SECTIONS.map((name) => (
              <li key={name} className={name === 'Modules' ? 'font-semibold' : 'text-ms-muted'}>
                {name}
              </li>
            ))}
          </ul>
          <div className="px-5 py-4">
            <p className="pb-3 text-[16px] font-semibold">Databases</p>
            <ModuleRows className="py-3 text-[15px]" />
          </div>
        </div>
      </div>
      <div
        className={`${frame} absolute bottom-0 right-0 w-[190px] rounded-[22px] border-[5px] !border-ms-field sm:w-[210px] dark:!border-ms-field-line`}
      >
        <p className="px-4 pb-2.5 pt-4 text-[15px] font-semibold">Computer Science</p>
        <div className="flex gap-3 border-y border-ms-line px-4 py-2 text-[13px]">
          <span className="text-ms-muted">Home</span>
          <span className="font-semibold">Modules</span>
          <span className="text-ms-muted">Grades</span>
        </div>
        <p className="px-4 py-2.5 text-[15px] font-semibold">Databases</p>
        <ModuleRows className="px-4 py-2.5 text-[14px]" />
      </div>
    </figure>
  );
}
