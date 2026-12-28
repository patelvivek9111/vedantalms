import React, { useEffect, useRef, useState } from 'react';
import { ms } from '../../../styles/ms';
import { bucketTimes } from './deskTime';

/* Checked for colour blindness and contrast on both page backgrounds (dataviz palette check). */
const SERIES = [
  { name: 'Asked', stroke: 'stroke-[#2a78d6] dark:stroke-[#3987e5]', fill: 'fill-[#2a78d6] dark:fill-[#3987e5]', key: 'bg-[#2a78d6] dark:bg-[#3987e5]' },
  { name: 'Solved', stroke: 'stroke-[#eb6834] dark:stroke-[#d95926]', fill: 'fill-[#eb6834] dark:fill-[#d95926]', key: 'bg-[#eb6834] dark:bg-[#d95926]' },
];
const H = 240;
const PAD = { top: 12, right: 12, bottom: 28, left: 40 };

/** A round number at or above the highest value, and the step between the lines of the grid. */
function scale(max: number): { top: number; step: number } {
  const rough = Math.max(1, max) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough)!);
  return { top: Math.ceil(Math.max(1, max) / step) * step, step };
}

export function AskedSolvedChart({ askedAt, solvedAt, from, to }: { askedAt: number[]; solvedAt: number[]; from: Date; to: Date }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [table]);

  const buckets = bucketTimes([askedAt, solvedAt], from, to);
  const weekly = buckets.length > 0 && buckets[0].end.getTime() - buckets[0].start.getTime() > 2 * 86_400_000;
  const { top, step } = scale(Math.max(...buckets.flatMap((b) => b.counts)));
  const x = (i: number) => PAD.left + (buckets.length < 2 ? 0 : (i / (buckets.length - 1)) * (width - PAD.left - PAD.right));
  const y = (n: number) => H - PAD.bottom - (n / top) * (H - PAD.top - PAD.bottom);
  const day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const label = (i: number) => (weekly ? `Week of ${day(buckets[i].start)}` : day(buckets[i].start));
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(width / 90))));

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const left = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((left - PAD.left) / (width - PAD.left - PAD.right)) * (buckets.length - 1));
    setAt(Math.max(0, Math.min(buckets.length - 1, i)));
  };
  const keys = (e: React.KeyboardEvent) => {
    const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!go) return;
    e.preventDefault();
    setAt((old) => Math.max(0, Math.min(buckets.length - 1, (old ?? (go > 0 ? -1 : buckets.length)) + go)));
  };

  return (
    <figure className="break-inside-avoid">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <figcaption className="text-[21px] font-semibold leading-snug">Asked and solved {weekly ? 'each week' : 'each day'}</figcaption>
        <button type="button" className="min-h-10 px-0 text-[16px] font-medium text-ms-accent underline decoration-ms-line underline-offset-4 hover:decoration-ms-accent print:hidden" onClick={() => setTable(!table)}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {table ? (
        <div className="mt-3 max-h-80 overflow-y-auto">
          <table className="w-full text-left text-[16px]">
            <thead>
              <tr className="border-b border-ms-line text-ms-muted">
                <th className="py-2 font-medium">{weekly ? 'Week' : 'Day'}</th>
                <th className="py-2 text-right font-medium">Asked</th>
                <th className="py-2 text-right font-medium">Solved</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b, i) => (
                <tr key={b.start.getTime()} className="border-b border-ms-line tabular-nums">
                  <td className="py-2">{label(i)}</td>
                  <td className="text-right">{b.counts[0]}</td>
                  <td className="text-right">{b.counts[1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <ul className="mt-1 flex gap-5 text-[15px] text-ms-muted">
            {SERIES.map((s) => (
              <li key={s.name} className="flex items-center gap-2">
                <span className={`h-0.5 w-4 print:[print-color-adjust:exact] ${s.key}`} aria-hidden />
                {s.name}
              </li>
            ))}
          </ul>
          <div ref={box} className="relative mt-2">
            <svg
              width={width}
              height={H}
              viewBox={`0 0 ${width} ${H}`}
              className="block max-w-full touch-pan-y outline-offset-2 print:h-auto print:w-full"
              role="img"
              tabIndex={0}
              aria-label={`${askedAt.length} asked and ${solvedAt.length} solved. Use the left and right arrow keys to read each ${weekly ? 'week' : 'day'}, or show the table.`}
              onPointerMove={move}
              onPointerLeave={() => setAt(null)}
              onKeyDown={keys}
              onBlur={() => setAt(null)}
            >
              {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((n) => (
                <g key={n}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(n)} y2={y(n)} className="stroke-ms-line" />
                  <text x={PAD.left - 10} y={y(n) + 5} textAnchor="end" className="fill-ms-muted text-[14px] tabular-nums">
                    {n.toLocaleString()}
                  </text>
                </g>
              ))}
              {buckets.map((b, i) =>
                i % every === 0 ? (
                  <text key={b.start.getTime()} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : x(i) > width - 40 ? 'end' : 'middle'} className="fill-ms-muted text-[14px]">
                    {day(b.start)}
                  </text>
                ) : null
              )}
              {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-ms-muted" />}
              {SERIES.map((s, n) => (
                <polyline key={s.name} points={buckets.map((b, i) => `${x(i)},${y(b.counts[n])}`).join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={s.stroke} />
              ))}
              {(at !== null || buckets.length === 1) &&
                SERIES.map((s, n) => <circle key={s.name} cx={x(at ?? 0)} cy={y(buckets[at ?? 0].counts[n])} r={5} strokeWidth={2} className={`${s.fill} stroke-ms-page`} />)}
            </svg>
            {at !== null && (
              <div
                className="pointer-events-none absolute top-0 rounded-md border border-ms-line bg-ms-page px-3 py-2 text-[15px] shadow-sm"
                style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}
                aria-live="polite"
              >
                <p className={ms.small}>{label(at)}</p>
                {SERIES.map((s, n) => (
                  <p key={s.name} className="flex items-center gap-2">
                    <span className={`h-0.5 w-3 ${s.key}`} aria-hidden />
                    <span className="font-semibold tabular-nums">{buckets[at].counts[n]}</span>
                    <span className="text-ms-muted">{s.name.toLowerCase()}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </figure>
  );
}
