import React from 'react';

/** Sample transcript. Subjects taught in both schools and colleges, with no class level. */
const COURSES = [
  { title: 'Computer Science', credits: 4, grade: 90 },
  { title: 'Mathematics', credits: 4, grade: 84 },
  { title: 'English', credits: 3, grade: 88 },
  { title: 'Economics', credits: 3, grade: 86 },
  { title: 'Environmental Studies', credits: 3, grade: 81 },
] as const;

export function TranscriptSheet() {
  return (
    <figure data-sheet className="bg-ms-page px-6 py-7 text-ms-ink sm:px-10 sm:py-10">
      <p className="ms-display text-[34px]">Transcript</p>
      <p className="mt-2 text-[17px] text-ms-muted">Meera Joshi</p>
      <table className="mt-8 w-full border-collapse text-[17px]">
        <thead>
          <tr className="border-b-2 border-ms-ink text-[15px] text-ms-muted">
            <th scope="col" className="py-2 text-left font-medium">Course</th>
            <th scope="col" className="px-4 py-2 text-right font-medium">Credits</th>
            <th scope="col" className="py-2 text-right font-medium">Grade</th>
          </tr>
        </thead>
        <tbody>
          {COURSES.map(({ title, credits, grade }) => (
            <tr key={title} className="border-b border-ms-line">
              <th scope="row" className="py-3 text-left font-medium">{title}</th>
              <td className="px-4 py-3 text-right tabular-nums">{credits}</td>
              <td className="py-3 text-right font-semibold tabular-nums">{grade}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-5 text-[15px] text-ms-muted">Sample record.</figcaption>
    </figure>
  );
}
