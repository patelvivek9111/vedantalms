import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { registrarGet } from './registrarApi';
import { ru } from './registrarUi';
import { RegistrarRecordsImport } from './RegistrarRecordsImport';
import { ClassGroupFields, ClassLevelFilter } from './ClassGroupFields';
import { STUDENT_JOBS } from './officeJobs';
import { STATUS_LABELS, StudentRecord, StudentStatus, errorMessage, fullName, sisPeople } from './sisPeopleApi';

type SignInAccount = {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  studentProfile?: { admissionNumber?: string };
};

const EMPTY_FORM = { admissionNumber: '', firstName: '', lastName: '', classLevel: '', section: '', dateOfBirth: '' };

/** A new address (another search, or another job) starts the page afresh. */
export function RegistrarRecords() {
  const { search } = useLocation();
  return <Records key={search} />;
}

function Records() {
  const navigate = useNavigate();
  // ?search= and ?login= fill the filters. ?job= picks a student for a job such as leaving. ?do= opens Add or Import.
  const [params] = useSearchParams();
  const initialSearch = params.get('search') || '';
  const initialLogin = params.get('login') || '';
  const job = STUDENT_JOBS.find((j) => j.id === params.get('job'));
  const [rows, setRows] = useState<StudentRecord[]>([]);
  const [accounts, setAccounts] = useState<SignInAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState(initialSearch);
  const [status, setStatus] = useState<string>(initialLogin === 'left' ? '' : 'enrolled');
  const [classLevel, setClassLevel] = useState('');
  const [login, setLogin] = useState(initialLogin);
  /** Only fetch once they search, show everyone, or land with a deep-link filter. */
  const [listed, setListed] = useState(() => Boolean(initialSearch.trim() || initialLogin));
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(params.get('do') === 'add');
  const [importing, setImporting] = useState(params.get('do') === 'import');
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  /** Past students about to lose their login, shown for a second look first. */
  const [ending, setEnding] = useState<StudentRecord[]>([]);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setEnding([]);
    const term = search.trim();
    try {
      const [res, accountRows] = await Promise.all([
        sisPeople.list({
          search: term || undefined,
          status: status || undefined,
          classLevel: classLevel.trim() || undefined,
          login: login || undefined,
          page,
          limit: 50,
        }),
        term.length >= 2
          ? registrarGet<{ data: SignInAccount[] }>('/api/registrar/students/search', { q: term, limit: '15' })
              .then((r) => r.data || [])
              .catch(() => [] as SignInAccount[])
          : Promise.resolve([] as SignInAccount[]),
      ]);
      const records = res.data || [];
      const linked = new Set(records.map((s) => s.userId).filter(Boolean));
      setRows(records);
      setAccounts(accountRows.filter((a) => !linked.has(a._id)));
      setTotal(res.pagination?.total || 0);
      setTotalPages(res.pagination?.totalPages || 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not load student records'));
    } finally {
      setLoading(false);
    }
  }, [search, status, classLevel, login, page]);

  useEffect(() => {
    if (!listed) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed, status, login, page, refresh, classLevel]);

  const runSearch = () => {
    setPage(1);
    setListed(true);
    setRefresh((n) => n + 1);
  };

  const endAccess = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await sisPeople.endLeftAccess(ending.map((s) => s._id));
      setNotice(`${data.ended} student${data.ended === 1 ? '' : 's'} can no longer sign in.`);
      setPage(1);
    } catch (err) {
      setError(errorMessage(err, 'Could not end access'));
    } finally {
      setEnding([]);
      setSaving(false);
      setRefresh((n) => n + 1);
    }
  };

  const showAll = () => {
    if (login === 'left') setLogin('');
    setSearch('');
    setClassLevel('');
    setPage(1);
    setListed(true);
    setRefresh((n) => n + 1);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await sisPeople.create({
        ...form,
        dateOfBirth: form.dateOfBirth || undefined,
      } as Partial<StudentRecord>);
      setForm(EMPTY_FORM);
      setAdding(false);
      navigate(`/registrar/records/${res.data._id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not add the student'));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof typeof EMPTY_FORM, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={ru.label}>
      {label}
      <input
        className={ru.input}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        {...props}
      />
    </label>
  );

  return (
    <div className={ru.page}>
      {job && (
        <div>
          <h2 className={ru.title}>{job.pick}</h2>
          <p className={ru.subtitle}>Search for the student, then choose them.</p>
        </div>
      )}
      <div className={job ? 'hidden' : ru.headerRow}>
        <div>
          <h2 className={ru.title}>Student records</h2>
          <p className={ru.subtitle}>
            Admission details, guardians and consent for every student in the school. Looking for sign-in accounts
            and course enrolments?{' '}
            <Link className={ru.link} to="/registrar/students">
              Student accounts
            </Link>
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={ru.btnSecondary} onClick={() => setImporting((v) => !v)}>
            {importing ? 'Close import' : 'Import'}
          </button>
          <button type="button" className={ru.btnPrimary} onClick={() => setAdding((v) => !v)}>
            {adding ? 'Cancel' : 'Add student'}
          </button>
        </div>
      </div>

      {importing && (
        <RegistrarRecordsImport
          onDone={() => {
            setListed(true);
            setRefresh((n) => n + 1);
          }}
        />
      )}

      {adding && (
        <form onSubmit={create} className={`${ru.card} grid gap-3 sm:grid-cols-3`} aria-label="Add student">
          {field('admissionNumber', 'Admission number', { placeholder: 'Leave blank for the next number' })}
          {field('firstName', 'First name', { required: true })}
          {field('lastName', 'Last name')}
          <ClassGroupFields
            classLevel={form.classLevel}
            section={form.section}
            onChange={({ classLevel, section }) => setForm((f) => ({ ...f, classLevel, section }))}
          />
          {field('dateOfBirth', 'Date of birth', { type: 'date' })}
          <div className="sm:col-span-3 flex justify-end">
            <button type="submit" className={ru.btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : 'Save and open'}
            </button>
          </div>
        </form>
      )}

      <form
        className={`${ru.card} flex flex-wrap items-end gap-2`}
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
      >
        <label className={`${ru.label} min-w-[200px] flex-1`}>
          Search
          <input
            autoFocus={Boolean(job)}
            className={ru.input}
            placeholder="Name, admission number, class like 6-A, or APAAR ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <ClassLevelFilter
          value={classLevel}
          onChange={(next) => {
            setClassLevel(next);
            setPage(1);
          }}
        />
        <label className={`${ru.label} w-40`}>
          Status
          <select
            className={ru.select}
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="">All</option>
            {(Object.keys(STATUS_LABELS) as StudentStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className={`${ru.label} w-56`}>
          Login
          <select
            className={ru.select}
            value={login}
            onChange={(e) => {
              setPage(1);
              setLogin(e.target.value);
              setEnding([]);
              setNotice('');
              // Nobody who left is enrolled, so that filter would hide them all.
              if (e.target.value === 'left') {
                setStatus('');
                setListed(true);
              } else if (login === 'left') setStatus('enrolled');
            }}
          >
            <option value="">Any</option>
            <option value="linked">Has a login</option>
            <option value="none">No login yet</option>
            <option value="left">Left, can still sign in</option>
          </select>
        </label>
        <button type="submit" className={ru.btnSecondary}>
          Search
        </button>
        <button type="button" className={ru.btnSecondary} onClick={showAll}>
          Show all students
        </button>
      </form>

      {error && <div className={ru.alertError}>{error}</div>}

      {notice && <div className={ru.alertOk} role="status">{notice}</div>}

      {login === 'left' && !loading && rows.length > 0 && (
        <section className={ru.card} aria-label="Past students who can still sign in">
          {ending.length ? (
            <>
              <p className="font-medium text-gray-900 dark:text-gray-100">
                End access for {ending.length === 1 ? fullName(ending[0]) : `these ${ending.length} students`}?
              </p>
              <p className={`${ru.muted} mt-1`}>
                They will be signed out and taken off their courses. Their records, marks and transcripts stay. If a student comes back, set
                their record to Enrolled and the login and courses return.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" className={ru.btnPrimary} disabled={saving} onClick={() => void endAccess()}>
                  {saving ? 'Ending…' : 'Yes, end access'}
                </button>
                <button type="button" className={ru.btnSecondary} disabled={saving} onClick={() => setEnding([])}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className={ru.muted}>These students have left, but their login still works. Nothing changes until you end it.</p>
              {rows.length > 1 && (
                <button type="button" className={ru.btnSecondary} onClick={() => setEnding(rows)}>
                  End access for all {rows.length} shown
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {!listed && !loading ? (
        <p className={ru.empty}>
          Search for a student, or choose <strong>Show all students</strong> to browse the full list.
        </p>
      ) : (
        <>
          {!job && accounts.length > 0 && (
            <section className={ru.card} aria-label="Sign-in accounts">
              <h3 className={ru.cardTitle}>Sign-in accounts</h3>
              <p className={`${ru.muted} mt-1`}>These students can log in. They do not have an admission record yet.</p>
              <ul className={`${ru.list} mt-2`}>
                {accounts.map((a) => (
                  <li key={a._id} className={`${ru.listItem} flex items-center justify-between gap-3`}>
                    <div className="min-w-0">
                      <div className="font-medium text-gray-900 dark:text-gray-100">
                        {[a.firstName, a.lastName].filter(Boolean).join(' ')}
                      </div>
                      <div className={ru.muted}>
                        {a.email}
                        {a.studentProfile?.admissionNumber ? ` · Adm ${a.studentProfile.admissionNumber}` : ''}
                      </div>
                    </div>
                    <Link className={ru.link} to={`/registrar/students/${a._id}`}>
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ul className={ru.list}>
            {rows.map((s) => (
              <li key={s._id} className={`${ru.listItem} flex items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <div className="font-medium text-gray-900 dark:text-gray-100">{fullName(s)}</div>
                  <div className={ru.muted}>
                    Adm {s.admissionNumber}
                    {s.classLevel ? ` · Class ${s.classLevel}${s.section ? `-${s.section}` : ''}` : ''}
                    {s.rollNumber ? ` · Roll ${s.rollNumber}` : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {!s.userId && <span className={ru.pillWarn}>No login</span>}
                  <span className={s.status === 'enrolled' ? ru.pillOk : ru.pillOff}>{STATUS_LABELS[s.status]}</span>
                  {login === 'left' && (
                    <button type="button" className={ru.link} aria-label={`End access for ${fullName(s)}`} onClick={() => setEnding([s])}>
                      End access
                    </button>
                  )}
                  {!job ? (
                    <Link className={ru.link} to={`/registrar/records/${s._id}`}>
                      Open
                    </Link>
                  ) : !job.statuses || job.statuses.includes(s.status) ? (
                    <Link className={ru.link} to={job.open(s._id)} aria-label={`Choose ${fullName(s)}`}>
                      Choose
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
            {!loading && !rows.length && !accounts.length && (
              <li className={ru.empty}>
                {login === 'left' && !search.trim()
                  ? 'No past students can still sign in.'
                  : search.trim()
                  ? `No student matches “${search.trim()}”.`
                  : 'No student records yet. Use “Add student” to create one.'}
              </li>
            )}
            {loading && <li className={ru.empty}>Loading…</li>}
          </ul>

          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <span className={ru.muted}>
                {total} students · page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button type="button" className={ru.btnSecondary} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </button>
                <button
                  type="button"
                  className={ru.btnSecondary}
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default RegistrarRecords;
