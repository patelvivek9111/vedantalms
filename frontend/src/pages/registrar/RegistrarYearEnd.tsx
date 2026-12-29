import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { feesApi } from '../fees/feesApi';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { FeePlanProgress, NextClass, YearEndClass, YearEndDetail, YearEndOverview, personName, yearEndApi } from './yearEndApi';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The end of the school year, step by step: next year's classes, each class, and the new bills. */
export function RegistrarYearEnd() {
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [data, setData] = useState<YearEndOverview | null>(null);
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (year?: string) => {
    try {
      const res = await yearEndApi.overview(year);
      setData(res.data);
      return res.data;
    } catch (err) {
      setError(errorMessage(err, 'Could not load year end'));
      return null;
    }
  }, []);

  useEffect(() => {
    void load().then((d) => d?.nextClasses.length && setOpenId(d.classes.find((c) => c.waiting)?._id || ''));
  }, [load]);

  if (!data) return <div className={ru.page}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</div>;

  const { year, nextYear, classes, nextClasses, plans } = data;
  const firstWaiting = (d: YearEndOverview) => d.classes.find((c) => c.waiting)?._id || '';
  const run = async (fn: () => Promise<string>, openNext = false) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setNotice(await fn());
      const d = await load(year);
      if (openNext && d) setOpenId(firstWaiting(d));
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const undecided = classes.filter((c) => c.waiting);
  const movesUp = classes.filter((c) => !c.passesOut);
  const last = classes.filter((c) => c.passesOut);
  const settled = (cs: YearEndClass[]) => cs.length > 0 && cs.every((c) => !c.waiting);
  const billed = plans.length > 0 && !undecided.length && plans.every((p) => !p.waiting);
  const steps = [
    { label: 'Next year’s classes', done: nextClasses.length > 0 },
    { label: 'Move each class up', done: settled(movesUp) },
    { label: last.length ? `Class ${[...new Set(last.map((c) => c.classLevel))].join(', ')} passes out` : 'Final class passes out', done: settled(last) },
    { label: 'Bills for the new year', done: billed },
  ];
  const now = steps.findIndex((s) => !s.done);
  const open = classes.find((c) => c._id === openId);

  return (
    <div className={ru.page}>
      <div className={ru.headerRow}>
        <div>
          <h1 className={ru.title}>Year end {year}</h1>
          <p className={ru.subtitle}>Do this after the last school day. Students leave this year’s register when you confirm their class.</p>
        </div>
        <label className={ru.label}>
          School year
          <select
            className={ru.select}
            value={year}
            onChange={(e) => {
              setNotice('');
              void load(e.target.value).then((d) => d && setOpenId(d.nextClasses.length ? firstWaiting(d) : ''));
            }}
          >
            {[...new Set([...data.years, year])].map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>

      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Steps">
        {steps.map((s, i) => (
          <li
            key={s.label}
            aria-current={i === now ? 'step' : undefined}
            className={`border-t-4 pt-2 text-[15px] ${s.done ? 'border-ms-accent text-ms-ink' : i === now ? 'border-amber-400 font-semibold text-ms-ink' : 'border-ms-line text-ms-muted'}`}
          >
            {s.label}
            {s.done ? ' ✓' : ''}
          </li>
        ))}
      </ol>

      {error && <div className={ru.alertError}>{error}</div>}
      {notice && (
        <div className={ru.alertOk} role="status">
          {notice}
        </div>
      )}

      {!classes.length ? (
        <section className={ru.card}>
          <p>No classes are set up for {year}, so there is nobody to move.</p>
          <Link className={ru.link} to="/registrar/timetable">
            Set up classes in Timetable
          </Link>
        </section>
      ) : (
        <>
          <section className={ru.card} aria-label="Next year’s classes">
            <h2 className={ru.sectionTitle}>Classes for {nextYear}</h2>
            {nextClasses.length ? (
              <p className={ru.muted}>
                {plural(nextClasses.length, 'class', 'classes')} ready: {nextClasses.map((c) => c.label).join(', ')}.{' '}
                <Link className={ru.link} to="/registrar/timetable">
                  Change them in Timetable
                </Link>
              </p>
            ) : (
              <>
                <p className={`${ru.muted} mb-3`}>
                  Start here. This copies this year’s {plural(classes.length, 'class', 'classes')} with their rooms and sizes. You can add or remove some afterwards in Timetable.
                </p>
                <button
                  type="button"
                  className={ru.btnPrimary}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const r = await yearEndApi.copyClasses(year);
                      return `${plural(r.data.created, 'class', 'classes')} set up for ${nextYear}.`;
                    }, true)
                  }
                >
                  Set up classes for {nextYear}
                </button>
              </>
            )}
          </section>

          {data.noClass.length > 0 && (
            <div className={ru.alertInfo}>
              <p>{plural(data.noClass.length, 'student is', 'students are')} not in any class below. Put them in a class first, or they will be missed.</p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {data.noClass.slice(0, 20).map((s) => (
                  <Link key={s._id} className={ru.link} to={`/registrar/records/${s._id}`}>
                    {s.name}
                    {s.label ? ` (${s.label})` : ''}
                  </Link>
                ))}
                {data.noClass.length > 20 && <span>and {data.noClass.length - 20} more</span>}
              </p>
            </div>
          )}

          {nextClasses.length > 0 && (
            <section aria-label="Decide each class" className="space-y-4">
              <h2 className="text-[17px] font-semibold text-ms-ink">Decide each class</h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {classes.map((c) => (
                  <li key={c._id}>
                    <button
                      type="button"
                      aria-pressed={c._id === openId}
                      onClick={() => setOpenId(c._id === openId ? '' : c._id)}
                      className={`w-full rounded-lg border bg-ms-page p-3 text-left ${c._id === openId ? 'border-ms-accent ring-1 ring-ms-accent' : 'border-ms-line hover:bg-ms-sunk'}`}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[16px] font-semibold text-ms-ink">Class {c.label}</span>
                        <span className={c.waiting ? (c.decided ? ru.pillWarn : ru.pill) : ru.pillOk}>
                          {c.waiting ? (c.decided ? 'Part done' : 'To do') : c.decided ? 'Done' : 'Empty'}
                        </span>
                      </span>
                      <span className="text-[15px] text-ms-muted">
                        {c.waiting ? `${plural(c.waiting, 'student')} to decide` : `${c.decided} decided`}
                        {c.passesOut ? ' · passes out' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {open && (
                <ClassPanel
                  key={`${open._id}-${open.waiting}-${open.decided}`}
                  classId={open._id}
                  year={year}
                  nextYear={nextYear}
                  nextClasses={nextClasses}
                  busy={busy}
                  onConfirm={(label, moves) =>
                    void run(async () => {
                      const r = await yearEndApi.decide(open._id, moves);
                      return `Class ${label} is done. ${plural(r.data.moved, 'student')} decided.`;
                    }, true)
                  }
                  onUndo={(id, name) =>
                    void run(async () => {
                      await yearEndApi.undo(id, year);
                      return `${name} is back in class ${open.label}, waiting for a decision.`;
                    })
                  }
                />
              )}
            </section>
          )}

          <Bills
            plans={plans}
            nextYear={nextYear}
            undecided={undecided.length}
            isAdmin={isAdmin}
            busy={busy}
            onMake={(p) =>
              void run(async () => {
                const r = await feesApi.applyStructure(p._id);
                return `${plural(r.data.bills, 'bill')} made for ${plural(r.data.students, 'student')} from ${p.name}.`;
              })
            }
          />
        </>
      )}
    </div>
  );
}

function ClassPanel({
  classId,
  year,
  nextYear,
  nextClasses,
  busy,
  onConfirm,
  onUndo,
}: {
  classId: string;
  year: string;
  nextYear: string;
  nextClasses: NextClass[];
  busy: boolean;
  onConfirm: (label: string, moves: { studentId: string; to: string }[]) => void;
  onUndo: (studentId: string, name: string) => void;
}) {
  const [detail, setDetail] = useState<YearEndDetail | null>(null);
  const [to, setTo] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    yearEndApi
      .classDetail(classId)
      .then(({ data }) => {
        if (cancelled) return;
        setDetail(data);
        setTo(Object.fromEntries(data.waiting.map((s) => [s._id, data.suggested])));
      })
      .catch((err) => !cancelled && setError(errorMessage(err, 'Could not load this class')));
    return () => {
      cancelled = true;
    };
  }, [classId]);

  if (!detail) return <div className={ru.card}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</div>;

  const { label, classLevel } = detail.class;
  const up = nextClasses.filter((c) => c.classLevel === detail.nextLevel);
  const same = nextClasses.filter((c) => c.classLevel === classLevel);
  const other = nextClasses.filter((c) => !up.includes(c) && !same.includes(c));
  const options = (
    <>
      {up.length > 0 && (
        <optgroup label="Moves up">
          {up.map((c) => (
            <option key={c._id} value={c._id}>
              Moves to {c.label}
            </option>
          ))}
        </optgroup>
      )}
      {same.length > 0 && (
        <optgroup label="Stays back">
          {same.map((c) => (
            <option key={c._id} value={c._id}>
              Stays in {c.label}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Finishes school here">
        <option value="out">Passes out</option>
      </optgroup>
      {other.length > 0 && (
        <optgroup label="Another class">
          {other.map((c) => (
            <option key={c._id} value={c._id}>
              Moves to {c.label}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
  const missing = detail.waiting.filter((s) => !to[s._id]).length;
  const stays = detail.waiting.filter((s) => same.some((c) => c._id === to[s._id])).length;
  const out = detail.waiting.filter((s) => to[s._id] === 'out').length;
  const moving = detail.waiting.length - missing - stays - out;

  return (
    <section className={ru.card} aria-label={`Class ${label}`}>
      <div className={ru.cardHead}>
        <h3 className="text-[19px] font-semibold text-ms-ink">Class {label}</h3>
        {detail.waiting.length > 1 && (
          <label className="flex items-center gap-2 text-[15px] text-ms-ink">
            Everyone
            <select
              className={ru.field}
              value=""
              onChange={(e) => e.target.value && setTo(Object.fromEntries(detail.waiting.map((s) => [s._id, e.target.value])))}
            >
              <option value="">Set all to…</option>
              {options}
            </select>
          </label>
        )}
      </div>

      {detail.waiting.length > 0 && (
        <>
          {!detail.suggested && (
            <p className={`${ru.alertInfo} mb-3`}>
              {detail.nextLevel && !up.length ? (
                <>
                  Class {detail.nextLevel} is not set up for {nextYear}.{' '}
                  <Link className={ru.link} to="/registrar/timetable">
                    Add it in Timetable
                  </Link>{' '}
                  first, then come back.
                </>
              ) : (
                `Class ${label} can go to more than one class in ${nextYear}. Choose where each student goes.`
              )}
            </p>
          )}
          <ul className={ru.list}>
            {detail.waiting.map((s) => (
              <li key={s._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
                <span className="min-w-0">
                  <span className="font-medium">{personName(s)}</span> <span className="text-[15px] text-ms-muted">{s.admissionNumber}</span>
                </span>
                <select
                  aria-label={`Next year for ${personName(s)}`}
                  className={`${ru.field} w-full sm:w-56 ${same.some((c) => c._id === to[s._id]) ? '!border-amber-400 !bg-amber-50 !text-amber-900' : ''}`}
                  value={to[s._id] || ''}
                  onChange={(e) => setTo((t) => ({ ...t, [s._id]: e.target.value }))}
                >
                  <option value="">Choose…</option>
                  {options}
                </select>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={ru.btnPrimary}
              disabled={busy || missing > 0}
              onClick={() => onConfirm(label, detail.waiting.map((s) => ({ studentId: s._id, to: to[s._id] })))}
            >
              {busy ? 'Saving…' : `Confirm class ${label}`}
            </button>
            <p className="text-[15px] text-ms-muted">
              {missing
                ? `${plural(missing, 'student')} still to choose.`
                : `${[moving && `${moving} move to a new class`, stays && `${stays} stay back`, out && `${out} pass out`].filter(Boolean).join(', ')}. Nothing changes until you confirm.`}
            </p>
          </div>
        </>
      )}

      {detail.decided.length > 0 && (
        <div className={detail.waiting.length ? 'mt-6' : ''}>
          <h4 className={ru.sectionTitle}>Decided</h4>
          <ul className={ru.list}>
            {detail.decided.map(({ student: s, result, to: where }) => (
              <li key={s._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
                <span className="font-medium">{personName(s)}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className={result === 'detained' ? ru.pillWarn : ru.pill}>
                    {result === 'graduated' ? 'Passed out' : result === 'detained' ? `Stays in ${where}` : `Moved to ${where}`}
                  </span>
                  {result === 'graduated' && (
                    <Link className={ru.link} to={`/registrar/records/${s._id}/leaving`}>
                      Certificates
                    </Link>
                  )}
                  <button type="button" className={ru.btnGhost} disabled={busy} aria-label={`Undo for ${personName(s)}`} onClick={() => onUndo(s._id, personName(s))}>
                    Undo
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!detail.waiting.length && !detail.decided.length && <p className={ru.muted}>No students were in this class in {year}.</p>}
    </section>
  );
}

function Bills({
  plans,
  nextYear,
  undecided,
  isAdmin,
  busy,
  onMake,
}: {
  plans: FeePlanProgress[];
  nextYear: string;
  undecided: number;
  isAdmin: boolean;
  busy: boolean;
  onMake: (p: FeePlanProgress) => void;
}) {
  return (
    <section className={ru.card} aria-label="Bills for the new year">
      <h2 className={ru.sectionTitle}>Bills for {nextYear}</h2>
      {!plans.length ? (
        <p className={ru.muted}>
          No fee plan is set up for {nextYear} yet. The accountant or school admin adds one in{' '}
          <Link className={ru.link} to="/registrar/fees">
            Fees
          </Link>
          .
        </p>
      ) : (
        <>
          <p className={`${ru.muted} mb-3`}>
            {undecided
              ? `Finish every class first, so each student is billed for the right class. ${plural(undecided, 'class is', 'classes are')} left.`
              : isAdmin
                ? 'Every class is decided. You can make the bills now.'
                : 'Every class is decided. The accountant or school admin can make the bills now.'}
          </p>
          <ul className={ru.list}>
            {plans.map((p) => (
              <li key={p._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
                <span>
                  <span className="font-medium">{p.name}</span> <span className="text-[15px] text-ms-muted">class {p.classLevels.join(', ')}</span>
                </span>
                {undecided > 0 ? (
                  <span className={ru.pillOff}>Waiting</span>
                ) : !p.waiting ? (
                  <span className={ru.pillOk}>{p.students ? 'Bills made' : 'No students'}</span>
                ) : isAdmin ? (
                  <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => onMake(p)}>
                    Make bills for {plural(p.waiting, 'student')}
                  </button>
                ) : (
                  <span className={ru.pillWarn}>{plural(p.waiting, 'student')} not billed</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default RegistrarYearEnd;
