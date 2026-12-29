import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { semesterNumbers } from './StudentCollegeCard';
import { SemesterChoice, SemesterDetail, SemesterEndOverview, SemesterGroup, semesterEndApi, studentName } from './semesterEndApi';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const keyOf = (g: { programId: string; semester: number }) => `${g.programId}|${g.semester}`;

/** The end of a college term: move each programme's students to their next semester, using their results. */
export function RegistrarSemesterEnd() {
  const [data, setData] = useState<SemesterEndOverview | null>(null);
  const [openKey, setOpenKey] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  const load = useCallback(async (termId?: string) => {
    try {
      const { data: d } = await semesterEndApi.overview(termId);
      setData(d);
      return d;
    } catch (err) {
      setError(errorMessage(err, 'Could not load semester end'));
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return <div className={ru.page}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</div>;

  const { term, terms, groups, programmes } = data;
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setNotice(await fn());
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
    // Reload after a failure too, since some students may already have moved.
    await load(term?._id);
    setVersion((v) => v + 1);
    setBusy(false);
  };
  const open = groups.find((g) => keyOf(g) === openKey);
  const running = term?.endDate && new Date(term.endDate) > new Date();

  return (
    <div className={ru.page}>
      <div className={ru.headerRow}>
        <div>
          <h1 className={ru.title}>Semester end</h1>
          <p className={ru.subtitle}>Do this after results are published. Each student’s results suggest what happens next, and you confirm it. They then choose courses for the new semester.</p>
        </div>
        {term && (
          <label className={ru.label}>
            Term that ended
            <select
              className={ru.select}
              value={term._id}
              onChange={(e) => {
                setNotice('');
                setError('');
                setOpenKey('');
                void load(e.target.value);
              }}
            >
              {terms.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && (
        <div className={ru.alertError} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={ru.alertOk} role="status">
          {notice}
        </div>
      )}

      {!programmes.length || !term ? (
        <section className={ru.card}>
          <p>{!programmes.length ? 'No degree programmes are set up yet.' : 'No terms are set up yet.'}</p>
          <Link className={ru.link} to={!programmes.length ? '/registrar/programs' : '/registrar/terms'}>
            {!programmes.length ? 'Add one under Programs' : 'Add one under Terms'}
          </Link>
        </section>
      ) : (
        <>
          {data.unplacedCount > 0 && <Unplaced data={data} busy={busy} onPlace={(body, label) => void run(async () => {
            const r = await semesterEndApi.place(body);
            return `${plural(r.data.placed, 'student')} placed in ${label}.`;
          })} />}
          {running && <p className={ru.alertInfo}>{term.name} has not ended yet. Only move students whose results are final.</p>}
          <section aria-label="Decide each semester" className="space-y-4">
            <h2 className="text-[17px] font-semibold text-ms-ink">Decide each semester</h2>
            {groups.length ? (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {groups.map((g) => (
                  <li key={keyOf(g)}>
                    <GroupButton group={g} open={keyOf(g) === openKey} onClick={() => setOpenKey(keyOf(g) === openKey ? '' : keyOf(g))} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={ru.muted}>No students are waiting for {term.name}.</p>
            )}
            {open && (
              <GroupPanel
                key={`${term._id}|${openKey}|${version}`}
                termId={term._id}
                group={open}
                busy={busy}
                onConfirm={(moves, reason) =>
                  void run(async () => {
                    const r = await semesterEndApi.decide(term._id, open.programId, open.semester, { moves, reason: reason || undefined });
                    return `${plural(r.data.moved, 'student')} decided in ${open.code} semester ${open.semester}.`;
                  })
                }
                onUndo={(id, name) =>
                  void run(async () => {
                    await semesterEndApi.undo(term._id, id);
                    return `${name} is back in semester ${open.semester}, waiting for a decision.`;
                  })
                }
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

function GroupButton({ group: g, open, onClick }: { group: SemesterGroup; open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={onClick}
      className={`h-full w-full rounded-lg border bg-ms-page p-3 text-left ${open ? 'border-ms-accent ring-1 ring-ms-accent' : 'border-ms-line hover:bg-ms-sunk'}`}
    >
      <span className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-[16px] font-semibold text-ms-ink">
          {g.code} semester {g.semester}
        </span>
        <span className={g.waiting ? (g.decided ? ru.pillWarn : ru.pill) : ru.pillOk}>{g.waiting ? (g.decided ? 'Part done' : 'To do') : 'Done'}</span>
      </span>
      <span className="text-[15px] text-ms-muted">
        {g.waiting ? `${plural(g.waiting, 'student')} to decide` : `${g.decided} decided`}
        {g.last ? ' · last semester' : ''}
      </span>
    </button>
  );
}

/** Students no semester includes, with one form to place many of them together. */
function Unplaced({
  data,
  busy,
  onPlace,
}: {
  data: SemesterEndOverview;
  busy: boolean;
  onPlace: (body: { studentIds: string[]; programId: string; semester: number; batch?: string }, label: string) => void;
}) {
  const active = data.programmes.filter((p) => p.isActive);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [programId, setProgramId] = useState(active[0]?._id || '');
  const [semester, setSemester] = useState('1');
  const [batch, setBatch] = useState('');
  const program = active.find((p) => p._id === programId);
  const shown = data.unplaced;
  const chosen = shown.filter((s) => picked.has(s._id)).map((s) => s._id);
  const all = chosen.length === shown.length;
  return (
    <details className={ru.card} open={data.unplacedCount <= 10}>
      <summary className="cursor-pointer text-[17px] font-semibold text-ms-ink">{plural(data.unplacedCount, 'student has', 'students have')} no programme or semester</summary>
      <p className={`${ru.muted} my-3`}>They can’t choose courses or be moved up until you place them. Tick them and choose where they are now.</p>
      <label className="mb-2 flex min-h-[44px] items-center gap-3 text-[16px] text-ms-ink">
        <input type="checkbox" className="h-5 w-5" checked={all} onChange={() => setPicked(new Set(all ? [] : shown.map((s) => s._id)))} />
        {shown.length < data.unplacedCount ? `Tick the ${shown.length} shown` : 'Tick all'}
      </label>
      <ul className={`${ru.list} max-h-80 overflow-y-auto`}>
        {shown.map((s) => (
          <li key={s._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <label className="flex min-w-0 items-center gap-3">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={picked.has(s._id)}
                onChange={() => setPicked((p) => { const n = new Set(p); if (!n.delete(s._id)) n.add(s._id); return n; })}
              />
              <span>
                <span className="font-medium">{s.name}</span> <span className="text-[15px] text-ms-muted">{s.admissionNumber}</span>
              </span>
            </label>
            {s.classLevel && <span className="text-[15px] text-ms-muted">{s.classLevel}</span>}
          </li>
        ))}
      </ul>
      <form
        className="mt-4 grid items-end gap-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          onPlace({ studentIds: chosen, programId, semester: Number(semester), batch: batch.trim() || undefined }, `${program?.code} semester ${semester}`);
          setPicked(new Set());
        }}
      >
        <label className={ru.label}>
          Programme
          <select
            className={ru.select}
            required
            value={programId}
            onChange={(e) => {
              setProgramId(e.target.value);
              setSemester('1');
            }}
          >
            {active.map((p) => (
              <option key={p._id} value={p._id}>
                {p.code} {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Semester now
          <select className={ru.select} value={semester} onChange={(e) => setSemester(e.target.value)}>
            {semesterNumbers(program).map((n) => (
              <option key={n} value={n}>
                Semester {n}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Batch (optional)
          <input className={ru.input} maxLength={20} value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="2026" />
        </label>
        <button type="submit" className={ru.btnPrimary} disabled={busy || !chosen.length || !programId}>
          {chosen.length ? `Place ${plural(chosen.length, 'student')}` : 'Place students'}
        </button>
      </form>
    </details>
  );
}

function GroupPanel({
  termId,
  group,
  busy,
  onConfirm,
  onUndo,
}: {
  termId: string;
  group: SemesterGroup;
  busy: boolean;
  onConfirm: (moves: { studentId: string; to: SemesterChoice }[], reason: string) => void;
  onUndo: (studentId: string, name: string) => void;
}) {
  const [detail, setDetail] = useState<SemesterDetail | null>(null);
  const [to, setTo] = useState<Record<string, SemesterChoice | ''>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const { programId, semester } = group;

  useEffect(() => {
    let cancelled = false;
    semesterEndApi
      .group(termId, programId, semester)
      .then(({ data }) => {
        if (cancelled) return;
        setDetail(data);
        setTo(Object.fromEntries(data.waiting.map((r) => [r.student._id, r.suggested])));
      })
      .catch((err) => !cancelled && setError(errorMessage(err, 'Could not load this semester')));
    return () => {
      cancelled = true;
    };
  }, [termId, programId, semester]);

  if (!detail) return <div className={ru.card}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</div>;

  const { waiting, decided, last } = detail;
  const forward: SemesterChoice = last ? 'finish' : 'up';
  const forwardLabel = last ? 'Completes the programme' : `Moves to semester ${semester + 1}`;
  const options = (
    <>
      <option value={forward}>{forwardLabel}</option>
      <option value="stay">Stays in semester {semester}</option>
    </>
  );
  const chosen = waiting.filter((r) => to[r.student._id]);
  const going = chosen.filter((r) => to[r.student._id] === forward);
  const pastRule = going.filter((r) => r.blockers.length);
  const later = waiting.length - chosen.length;
  const summary = [
    going.length && `${going.length} ${last ? (going.length === 1 ? 'completes' : 'complete') : going.length === 1 ? 'moves up' : 'move up'}`,
    chosen.length - going.length && `${chosen.length - going.length} ${chosen.length - going.length === 1 ? 'stays' : 'stay'}`,
    later && `${later} left for later`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <section className={ru.card} aria-label={`${group.code} semester ${semester}`}>
      <div className={ru.cardHead}>
        <h3 className="text-[19px] font-semibold text-ms-ink">
          {detail.program.name}, semester {semester} of {detail.semesters}
        </h3>
        {waiting.length > 1 && (
          <label className="flex items-center gap-2 text-[15px] text-ms-ink">
            Everyone
            <select className={ru.field} value="" onChange={(e) => e.target.value && setTo(Object.fromEntries(waiting.map((r) => [r.student._id, e.target.value as SemesterChoice])))}>
              <option value="">Set all to…</option>
              {options}
            </select>
          </label>
        )}
      </div>

      {waiting.length > 0 && (
        <>
          <ul className={ru.list}>
            {waiting.map((r) => {
              const name = studentName(r.student);
              const value = to[r.student._id] || '';
              return (
                <li key={r.student._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
                  <div className="min-w-0 flex-1 basis-72">
                    <p>
                      <Link className="font-medium text-ms-ink hover:underline" to={`/registrar/records/${r.student._id}`}>
                        {name}
                      </Link>{' '}
                      <span className="text-[15px] text-ms-muted">{r.student.admissionNumber}</span>
                    </p>
                    <p className="text-[15px] text-ms-muted">
                      SGPA {r.sgpa ?? '–'} · CGPA {r.cgpa ?? '–'} · {plural(r.creditsEarned, 'credit')} earned
                    </p>
                    {r.blockers.map((b) => (
                      <p key={b} className="text-[15px] text-amber-800 dark:text-amber-300">
                        {b}
                      </p>
                    ))}
                    {r.notes.map((n) => (
                      <p key={n} className="text-[15px] text-ms-muted">
                        {n}
                      </p>
                    ))}
                  </div>
                  <select
                    aria-label={`What happens to ${name}`}
                    className={`${ru.field} w-full sm:w-64 ${value === 'stay' ? '!border-amber-400 !bg-amber-50 !text-amber-900' : ''}`}
                    value={value}
                    onChange={(e) => setTo((t) => ({ ...t, [r.student._id]: e.target.value as SemesterChoice | '' }))}
                  >
                    <option value="">Decide later</option>
                    {options}
                  </select>
                </li>
              );
            })}
          </ul>
          {pastRule.length > 0 && (
            <label className={`${ru.label} mt-4 max-w-xl`}>
              Why {pastRule.map((r) => studentName(r.student)).slice(0, 3).join(', ')}
              {pastRule.length > 3 ? ` and ${pastRule.length - 3} more` : ''} can go past the rules
              <input className={ru.input} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Allowed by the Dean, letter 14 June" />
            </label>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={ru.btnPrimary}
              disabled={busy || !chosen.length || (pastRule.length > 0 && !reason.trim())}
              onClick={() => onConfirm(chosen.map((r) => ({ studentId: r.student._id, to: to[r.student._id] as SemesterChoice })), pastRule.length ? reason.trim() : '')}
            >
              {busy ? 'Saving…' : `Confirm ${plural(chosen.length, 'student')}`}
            </button>
            <p className="text-[15px] text-ms-muted">{summary}. Nothing changes until you confirm.</p>
          </div>
        </>
      )}

      {decided.length > 0 && (
        <div className={waiting.length ? 'mt-6' : ''}>
          <h4 className={ru.sectionTitle}>Decided</h4>
          <ul className={ru.list}>
            {decided.map(({ student, result, toSemester, backlogs, reason: why }) => (
              <li key={student._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
                <span>
                  <span className="font-medium">{studentName(student)}</span>
                  {(backlogs.length > 0 || why) && (
                    <span className="block text-[15px] text-ms-muted">{[backlogs.length && `Still to pass: ${backlogs.join(', ')}`, why && `Reason: ${why}`].filter(Boolean).join(' · ')}</span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className={result === 'stayed' ? ru.pillWarn : ru.pill}>
                    {result === 'completed' ? 'Completed the programme' : result === 'stayed' ? `Stays in semester ${toSemester}` : `Moved to semester ${toSemester}`}
                  </span>
                  {result === 'completed' && (
                    <Link className={ru.link} to={`/registrar/records/${student._id}/leaving`}>
                      Certificates
                    </Link>
                  )}
                  <button type="button" className={ru.btnGhost} disabled={busy} aria-label={`Undo for ${studentName(student)}`} onClick={() => onUndo(student._id, studentName(student))}>
                    Undo
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!waiting.length && !decided.length && <p className={ru.muted}>No students here.</p>}
    </section>
  );
}

export default RegistrarSemesterEnd;
