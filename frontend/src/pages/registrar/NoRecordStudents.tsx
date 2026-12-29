import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ru } from './registrarUi';
import { ClassGroupFields } from './ClassGroupFields';
import { Program, collegeApi } from './collegeApi';
import { semesterNumbers } from './StudentCollegeCard';
import { RecordsFromLogins, SignInAccount, errorMessage, fullName, sisPeople } from './sisPeopleApi';
import { useRegistrarMode } from './useRegistrarMode';

const PAGE = 20;
/** The server takes this many in one go. */
const MOST = 200;
const NO_PLACE = { classLevel: '', section: '', programId: '', semester: '' };
const people = (n: number) => `${n} student${n === 1 ? '' : 's'}`;
const canTick = (a: SignInAccount) => !a.suspended && !a.match?.sure;

/** Students who can sign in but have no Office record, with a way to create the records together. */
export function NoRecordStudents({ search, refresh, onCount, onCreated }: { search: string; refresh: number; onCount: (n: number) => void; onCreated: () => void }) {
  const { isCollege, modules } = useRegistrarMode();
  const [rows, setRows] = useState<SignInAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [at, setAt] = useState({ search, page: 1 });
  /** Kept while paging and searching, so a class can be gathered from several searches. */
  const [ticked, setTicked] = useState<Map<string, SignInAccount>>(new Map());
  const [place, setPlace] = useState(NO_PLACE);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RecordsFromLogins | null>(null);
  const page = at.search === search ? at.page : 1;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const college = isCollege || modules.includes('college');

  useEffect(() => {
    let cancelled = false;
    sisPeople
      .withoutRecord({ search: search || undefined, page, limit: PAGE })
      .then((r) => {
        if (cancelled) return;
        const n = r.pagination?.total || 0;
        setError('');
        setRows(r.data || []);
        setTotal(n);
        onCount(n);
        // The last page can empty once its students have records.
        if (page > 1 && !r.data?.length) setAt({ search, page: 1 });
      })
      .catch((err) => !cancelled && setError(errorMessage(err, 'Could not load students without a record')));
    return () => {
      cancelled = true;
    };
  }, [search, page, refresh, onCount]);

  useEffect(() => {
    if (!college) return;
    collegeApi
      .programs()
      .then((r) => setPrograms((r.data || []).filter((p) => p.level !== 'school')))
      .catch(() => setPrograms([]));
  }, [college]);

  const tick = (accounts: SignInAccount[], on: boolean) =>
    setTicked((was) => {
      const next = new Map(was);
      accounts.forEach((a) => (on ? next.set(a._id, a) : next.delete(a._id)));
      return next;
    });

  // A record with the same name may be the same student, so those are left for staff to tick one by one.
  const easy = rows.filter((a) => canTick(a) && !a.match);
  const allTicked = easy.length > 0 && easy.every((a) => ticked.has(a._id));
  const names = [...ticked.values()].map(fullName);
  const sameName = (a: SignInAccount) => rows.some((b) => b._id !== a._id && fullName(b).toLowerCase() === fullName(a).toLowerCase());
  const program = programs.find((p) => p._id === place.programId);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setResult(null);
    try {
      const { data } = await sisPeople.createFromLogins({
        userIds: [...ticked.keys()],
        classLevel: place.classLevel || undefined,
        section: place.section || undefined,
        programId: place.programId || undefined,
        semester: Number(place.semester) || undefined,
      });
      setResult(data);
      setTicked(new Map());
      onCreated();
    } catch (err) {
      setError(errorMessage(err, 'Could not create the records'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {error && <div className={ru.alertError}>{error}</div>}
      {result && result.created.length > 0 && (
        <div className={ru.alertOk} role="status">
          {result.created.length === 1 ? `${result.created[0].name} now has an Office record.` : `${people(result.created.length)} now have an Office record.`}
        </div>
      )}
      {result && result.skipped.length > 0 && (
        <div className={ru.alertWarn} role="status">
          No record was created for:
          <ul className="mt-1 list-disc pl-5">
            {result.skipped.map((s) => (
              <li key={s.userId}>
                {s.name}: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(rows.length > 0 || ticked.size > 0) && (
        <section className={ru.card} aria-labelledby="no-record-title">
          <h3 id="no-record-title" className={ru.cardTitle}>
            No Office record yet ({total})
          </h3>
          <p className={`${ru.muted} mt-1`}>
            These students can sign in, but fees, attendance and year end leave them out until they have a record. Tick them to create their records.
          </p>
          {easy.length > 0 && (
            <label className="mt-3 flex w-fit items-center gap-3 px-4 py-2 text-[16px] font-medium">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={allTicked} onChange={() => tick(easy, !allTicked)} />
              {pages > 1 ? 'Tick everyone on this page' : 'Tick everyone'}
            </label>
          )}
          <ul className={`${ru.list} mt-2`}>
            {rows.map((a) => (
              <li key={a._id} className={`${ru.listItem} flex items-center justify-between gap-3`}>
                <label className="flex min-w-0 items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    aria-label={`Tick ${fullName(a)}, ${a.email}`}
                    disabled={!canTick(a)}
                    checked={ticked.has(a._id)}
                    onChange={(e) => tick([a], e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{fullName(a)}</span>
                    <span className={`${ru.muted} block break-words`}>
                      {a.email}
                      {a.admissionNumber ? ` · Adm ${a.admissionNumber}` : ''}
                    </span>
                    {!a.match && sameName(a) && <span className={`${ru.muted} block`}>Another login here has the same name. Check they are two students.</span>}
                  </span>
                </label>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-3">
                  {a.suspended && <span className={ru.pillOff}>Login suspended</span>}
                  {a.match && (
                    <Link className={ru.link} to={`/registrar/records/${a.match.recordId}?tab=details`}>
                      {a.match.sure ? `Link to record ${a.match.admissionNumber}` : `Same name as ${a.match.admissionNumber}`}
                    </Link>
                  )}
                  <Link className={ru.link} to={`/registrar/students/${a._id}`} aria-label={`Open ${fullName(a)}, ${a.email}`}>
                    Open
                  </Link>
                </span>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className={ru.muted}>
                Page {page} of {pages}
              </span>
              <div className="flex gap-2">
                <button type="button" className={ru.btnSecondary} aria-label="Previous students without a record" disabled={page <= 1} onClick={() => setAt({ search, page: page - 1 })}>
                  Previous
                </button>
                <button type="button" className={ru.btnSecondary} aria-label="More students without a record" disabled={page >= pages} onClick={() => setAt({ search, page: page + 1 })}>
                  Next
                </button>
              </div>
            </div>
          )}
          {ticked.size > 0 && (
            <form className="mt-4 border-t border-ms-line pt-4" aria-label="Create Office records" onSubmit={create}>
              <p className="font-medium">
                {people(ticked.size)} ticked: {names.slice(0, 4).join(', ')}
                {names.length > 4 ? ` and ${names.length - 4} more` : ''}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
                {!isCollege && (
                  <ClassGroupFields classLevel={place.classLevel} section={place.section} onChange={(next) => setPlace((p) => ({ ...p, ...next }))} />
                )}
                {college && (
                  <>
                    <label className={ru.label}>
                      Programme
                      <select className={ru.select} value={place.programId} onChange={(e) => setPlace((p) => ({ ...p, programId: e.target.value, semester: e.target.value ? '1' : '' }))}>
                        <option value="">Not in a programme</option>
                        {programs.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.code} {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={ru.label}>
                      Semester
                      <select className={ru.select} value={place.semester} disabled={!place.programId} onChange={(e) => setPlace((p) => ({ ...p, semester: e.target.value }))}>
                        {!place.programId && <option value="">Choose a programme first</option>}
                        {place.programId &&
                          semesterNumbers(program).map((n) => (
                            <option key={n} value={n}>
                              Semester {n}
                            </option>
                          ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
              <p className={`${ru.muted} mt-3`}>
                Their login, courses and grades stay as they are.
                {place.classLevel ? ' They also join the courses of this class.' : ''}
              </p>
              {ticked.size > MOST && <p className={`${ru.alertWarn} mt-3`}>Create up to {MOST} records at a time.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="submit" className={ru.btnPrimary} disabled={saving || ticked.size > MOST}>
                  {saving ? 'Creating…' : ticked.size === 1 ? 'Create 1 record' : `Create ${ticked.size} records`}
                </button>
                <button type="button" className={ru.btnSecondary} disabled={saving} onClick={() => setTicked(new Map())}>
                  Clear ticks
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </>
  );
}

export default NoRecordStudents;
