import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ru } from './registrarUi';
import { RegistrarRecordsImport } from './RegistrarRecordsImport';
import { STATUS_LABELS, StudentRecord, StudentStatus, errorMessage, fullName, sisPeople } from './sisPeopleApi';

const EMPTY_FORM = { admissionNumber: '', firstName: '', lastName: '', classLevel: '', section: '', dateOfBirth: '' };

export function RegistrarRecords() {
  const navigate = useNavigate();
  // Office home's "Find a student" box opens this page with ?search=.
  const [params] = useSearchParams();
  const [rows, setRows] = useState<StudentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState(() => params.get('search') || '');
  const [status, setStatus] = useState<string>('enrolled');
  const [classLevel, setClassLevel] = useState('');
  const [login, setLogin] = useState(() => params.get('login') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await sisPeople.list({
        search: search.trim() || undefined,
        status: status || undefined,
        classLevel: classLevel.trim() || undefined,
        login: login || undefined,
        page,
        limit: 50,
      });
      setRows(res.data || []);
      setTotal(res.pagination?.total || 0);
      setTotalPages(res.pagination?.totalPages || 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not load student records'));
    } finally {
      setLoading(false);
    }
  }, [search, status, classLevel, login, page]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, login, page]);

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
      <div className={ru.cardHead}>
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">Student records</h2>
          <p className={ru.muted}>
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

      {importing && <RegistrarRecordsImport onDone={() => void load()} />}

      {adding && (
        <form onSubmit={create} className={`${ru.card} grid gap-3 sm:grid-cols-3`} aria-label="Add student">
          {field('admissionNumber', 'Admission number', { placeholder: 'Leave blank for the next number' })}
          {field('firstName', 'First name', { required: true })}
          {field('lastName', 'Last name')}
          {field('classLevel', 'Class or year', { placeholder: 'e.g. 8' })}
          {field('section', 'Section', { placeholder: 'e.g. A' })}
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
          setPage(1);
          void load();
        }}
      >
        <label className={`${ru.label} min-w-[200px] flex-1`}>
          Search
          <input
            className={ru.input}
            placeholder="Name, admission number or APAAR ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className={`${ru.label} w-28`}>
          Class
          <input className={ru.input} value={classLevel} onChange={(e) => setClassLevel(e.target.value)} />
        </label>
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
        <label className={`${ru.label} w-40`}>
          Login
          <select
            className={ru.select}
            value={login}
            onChange={(e) => {
              setPage(1);
              setLogin(e.target.value);
            }}
          >
            <option value="">Any</option>
            <option value="linked">Has a login</option>
            <option value="none">No login yet</option>
          </select>
        </label>
        <button type="submit" className={ru.btnSecondary}>
          Search
        </button>
      </form>

      {error && <div className={ru.alertError}>{error}</div>}

      <ul className={ru.list}>
        {rows.map((s) => (
          <li key={s._id} className={`${ru.listItem} flex items-center justify-between gap-3`}>
            <div className="min-w-0">
              <div className="font-medium text-slate-900 dark:text-slate-100">{fullName(s)}</div>
              <div className={ru.muted}>
                Adm {s.admissionNumber}
                {s.classLevel ? ` · Class ${s.classLevel}${s.section ? `-${s.section}` : ''}` : ''}
                {s.rollNumber ? ` · Roll ${s.rollNumber}` : ''}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {!s.userId && <span className={ru.pillWarn}>No login</span>}
              <span className={s.status === 'enrolled' ? ru.pillOk : ru.pillOff}>{STATUS_LABELS[s.status]}</span>
              <Link className={ru.link} to={`/registrar/records/${s._id}`}>
                Open
              </Link>
            </div>
          </li>
        ))}
        {!loading && !rows.length && <li className={ru.empty}>No student records yet. Use “Add student” to create one.</li>}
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
    </div>
  );
}

export default RegistrarRecords;
