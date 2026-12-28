import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ms } from '../../../styles/ms';
import { formatDay, helpApi, helpError, topicLabel, type DeskReport, type ReportTotals } from '../helpApi';
import { helpUi } from '../helpUi';
import { AskedSolvedChart } from './AskedSolvedChart';
import { duration, periodRange, PERIODS, type PeriodId } from './deskTime';

const share = (good: number, rated: number) => (rated ? `${Math.round((good / rated) * 100)}%` : 'None yet');

/** How a number compares with the period before, in words and without claiming more than it shows. */
function compare(now: number | null, before: number | null, show: (n: number) => string): string {
  if (now === null || before === null) return '';
  if (now === before) return 'Same as before';
  return `${show(before)} before`;
}

function Figures({ totals: t, before: b, open, late }: { totals: ReportTotals; before: ReportTotals; open: number; late: number }) {
  const count = (n: number) => n.toLocaleString();
  const figures = [
    { label: 'Asked for help', value: count(t.asked), note: compare(t.asked, b.asked, count) },
    { label: 'Solved', value: count(t.solved), note: compare(t.solved, b.solved, count) },
    { label: 'Usual first reply', value: duration(t.firstReplyMinutes), note: compare(t.firstReplyMinutes, b.firstReplyMinutes, duration) || 'In working hours' },
    { label: 'First replies on time', value: t.onTime === null ? 'None yet' : `${t.onTime}%`, note: compare(t.onTime, b.onTime, (n) => `${n}%`) },
    { label: 'Said it was solved', value: share(t.good, t.rated), note: t.rated ? `${count(t.rated)} ${t.rated === 1 ? 'person' : 'people'} answered` : '' },
    { label: 'Need a reply now', value: count(open), note: late ? `${count(late)} late` : 'None late', late: late > 0 },
  ];
  return (
    <dl className="grid grid-cols-2 border-t border-ms-line sm:grid-cols-3 lg:grid-cols-6">
      {figures.map((f) => (
        <div key={f.label} className="border-b border-ms-line py-4 pr-4">
          <dt className="text-[15px] text-ms-muted">{f.label}</dt>
          <dd>
            <span className="mt-1 block text-[26px] font-semibold leading-tight">{f.value}</span>
            <span className={`text-[15px] ${f.late ? 'font-semibold text-red-700 dark:text-red-300' : 'text-ms-muted'}`}>{f.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const cell = 'py-2.5 pl-4 text-right tabular-nums whitespace-nowrap';

function Table({ title, note, head, rows }: { title: string; note?: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="min-w-0 break-inside-avoid print:pt-8">
      <h2 className={helpUi.h2}>{title}</h2>
      {note && <p className={`${ms.small} mt-1`}>{note}</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-[16px]">
          <thead>
            <tr className="border-b border-ms-line text-[15px] text-ms-muted">
              {head.map((h, i) => (
                <th key={h} scope="col" className={`font-medium ${i ? cell : 'py-2.5'}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, n) => (
              <tr key={n} className="border-b border-ms-line">
                <th scope="row" className="min-w-32 break-words py-2.5 font-normal">
                  {r[0]}
                </th>
                {r.slice(1).map((v, i) => (
                  <td key={i} className={cell}>
                    {typeof v === 'number' ? v.toLocaleString() : v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Topics({ topics, asked }: { topics: DeskReport['topics']; asked: number }) {
  const most = Math.max(...topics.map((t) => t.n));
  return (
    <section className="break-inside-avoid">
      <h2 className={helpUi.h2}>What people asked about</h2>
      <ul className="mt-3 space-y-3">
        {topics.map((t) => (
          <li key={t.topic} className="text-[16px]">
            <div className="flex justify-between gap-4">
              <span>{topicLabel(t.topic)}</span>
              <span className="tabular-nums">
                {t.n.toLocaleString()} <span className="text-ms-muted">({Math.round((t.n / asked) * 100)}%)</span>
              </span>
            </div>
            <div className="mt-1 h-2 rounded-r bg-[#2a78d6] print:[print-color-adjust:exact] dark:bg-[#3987e5]" style={{ width: `${(t.n / most) * 100}%` }} aria-hidden />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DeskReports() {
  const [params, setParams] = useSearchParams();
  const period = (PERIODS.find((p) => p.id === params.get('period')) ?? PERIODS[1]).id;
  const [report, setReport] = useState<{ period: PeriodId; data: DeskReport } | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const { from, to } = periodRange(period);

  useEffect(() => {
    let gone = false;
    setError('');
    const range = periodRange(period);
    helpApi
      .deskReport(range.from, range.to)
      .then((data) => !gone && setReport({ period, data }))
      .catch((err) => !gone && setError(helpError(err, 'We could not load the report.')));
    return () => {
      gone = true;
    };
  }, [period, again]);

  const data = report?.data;
  const shownRange = report ? periodRange(report.period) : { from, to };
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="print:hidden">
          <label htmlFor="period" className={ms.label}>
            Period
          </label>
          <select
            id="period"
            value={period}
            onChange={(e) =>
              setParams((old) => {
                const next = new URLSearchParams(old);
                next.set('period', e.target.value);
                return next;
              }, { replace: true })
            }
            className={`${helpUi.field} min-w-48`}
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <h2 className="hidden text-[24px] font-semibold print:block">
          Help desk report, {formatDay(shownRange.from.toISOString())} to {formatDay(new Date(shownRange.to.getTime() - 1).toISOString())}
        </h2>
        <button type="button" className={`${ms.btnSecondary} print:hidden`} disabled={!data} onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      {error ? (
        <div className="mt-6">
          <p role="alert" className={helpUi.error}>
            {error}
          </p>
          <button type="button" className={`${helpUi.btnQuiet} mt-4`} onClick={() => setAgain((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p className={`${ms.body} mt-6`}>Loading the report…</p>
      ) : (
        <div className={`mt-7 space-y-12 transition-opacity ${report.period !== period ? 'opacity-50' : ''}`} aria-busy={report.period !== period}>
          <div>
            <Figures totals={data.totals} before={data.before} open={data.open} late={data.late} />
            <p className={`${ms.small} mt-3`}>“Before” is the same number of days just before this period. Half of the first replies were faster than the usual first reply.</p>
          </div>
          {data.totals.asked + data.totals.solved === 0 ? (
            <p className={ms.body}>Nobody asked for help in this period.</p>
          ) : (
            <>
              <AskedSolvedChart askedAt={data.askedAt} solvedAt={data.solvedAt} from={shownRange.from} to={shownRange.to} />
              <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-12 lg:grid-cols-2">
                {data.topics.length > 0 && <Topics topics={data.topics} asked={data.totals.asked} />}
                {data.people && data.people.length > 0 && (
                  <Table
                    title="Who answered"
                    head={['Name', 'Solved', 'Usual first reply', 'Said solved']}
                    rows={data.people.map((p) => [p.name, p.solved, duration(p.firstReplyMinutes), share(p.good, p.rated)])}
                  />
                )}
              </div>
            </>
          )}
          {data.schools && data.schools.length > 0 && (
            <Table
              title="Schools"
              note="Counts only. You can read a request once its school passes it on."
              head={['School', 'Asked', 'Passed on', 'Need a reply', 'Late']}
              rows={data.schools.map((s) => [s.name, s.asked, s.passedOn, s.open, s.late])}
            />
          )}
        </div>
      )}
    </>
  );
}
