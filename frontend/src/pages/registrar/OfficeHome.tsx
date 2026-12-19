import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { OverviewPanel } from '../insights/Insights';
import { insightsApi, inr, type Overview } from './insightsApi';
import { registrarGet } from './registrarApi';
import { RegistrarDashboard } from './RegistrarDashboard';
import { ru } from './registrarUi';
import { buildOfficeMenu } from './officeNav';
import { useRegistrarMode } from './useRegistrarMode';
import { sisPeople } from './sisPeopleApi';
import { currentAcademicYear, timetableApi } from './timetableApi';

type DashboardCounts = {
  activeHolds: number;
  sisErrors: number;
};

type Todo = { key: string; text: string; to: string; action: string };

/** Things that need someone today. Only non-zero ones show. */
function buildTodos(
  o: Overview | null,
  d: DashboardCounts | null,
  can: (to: string) => boolean,
  noLogin = 0,
  unplaced: { label: string; studentCount: number }[] = []
): Todo[] {
  const todos: Todo[] = [];
  const st = o?.admissions?.stages || {};
  const waiting = (st.applied || 0) + (st.under_review || 0) + (st.test_scheduled || 0);
  if (waiting > 0) {
    todos.push({
      key: 'admissions',
      text: `${waiting} admission application${waiting === 1 ? '' : 's'} waiting for a decision`,
      to: '/registrar/admissions',
      action: 'Review',
    });
  }
  if (o?.money && o.money.overdueStudents > 0) {
    todos.push({
      key: 'fees',
      text: `${o.money.overdueStudents} student${o.money.overdueStudents === 1 ? '' : 's'} with overdue fees (${inr(o.money.overdue)})`,
      to: '/registrar/fees',
      action: 'Follow up',
    });
  } else if (o?.money && o.money.outstanding > 0) {
    todos.push({
      key: 'fees-due',
      text: `Fees still to collect (${inr(o.money.outstanding)})`,
      to: '/registrar/fees',
      action: 'Open fees',
    });
  }
  if (o?.welfare && o.welfare.seriousOpen > 0) {
    todos.push({
      key: 'welfare',
      text: `${o.welfare.seriousOpen} serious welfare concern${o.welfare.seriousOpen === 1 ? '' : 's'} open`,
      to: '/registrar/welfare',
      action: 'Open',
    });
  }
  if (d && d.sisErrors > 0) {
    todos.push({
      key: 'sis',
      text: `${d.sisErrors} imported row${d.sisErrors === 1 ? '' : 's'} need checking`,
      to: '/registrar/sis',
      action: 'Check',
    });
  }
  if (noLogin > 0) {
    todos.push({
      key: 'logins',
      text: `${noLogin} enrolled student${noLogin === 1 ? ' has' : 's have'} no login linked to their record`,
      to: '/registrar/records?login=none',
      action: 'Link logins',
    });
  }
  if (unplaced.length) {
    const students = unplaced.reduce((n, c) => n + c.studentCount, 0);
    const labels = unplaced.map((c) => c.label).join(', ');
    todos.push({
      key: 'unplaced',
      text: `${students} enrolled student${students === 1 ? '' : 's'} ${students === 1 ? 'is' : 'are'} in ${labels}, which ${unplaced.length === 1 ? 'is' : 'are'} not set up as a class`,
      to: '/registrar/timetable',
      action: 'Set up class',
    });
  }
  return todos.filter((t) => can(t.to.split('?')[0]));
}

const QUICK_ACTIONS: { to: string; label: string; hint: string }[] = [
  { to: '/registrar/records', label: 'Student records', hint: 'Add or find a student' },
  { to: '/registrar/admissions', label: 'Admissions', hint: 'Applications and offers' },
  { to: '/registrar/fees', label: 'Fees', hint: 'Collect a payment' },
  { to: '/registrar/attendance', label: 'Attendance', hint: 'Today’s registers' },
  { to: '/registrar/circulars', label: 'Notices', hint: 'Send a circular' },
  { to: '/registrar/certificates', label: 'Certificates', hint: 'Issue a document' },
];

function SchoolOfficeHome({ role }: { role: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { flags, modules } = useRegistrarMode();
  const [q, setQ] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [noLogin, setNoLogin] = useState(0);
  const [unplaced, setUnplaced] = useState<{ label: string; studentCount: number }[]>([]);

  const allowed = useMemo(
    () => buildOfficeMenu({ role, modeNav: flags.nav, modeLabels: flags.navLabels, modules }).allowed.map((i) => i.to),
    [role, flags, modules]
  );
  const can = (to: string) => allowed.includes(to);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      insightsApi.overview().then((r) => r.data).catch(() => null),
      registrarGet<{ data: DashboardCounts }>('/api/registrar/dashboard').then((r) => r.data).catch(() => null),
      sisPeople.list({ status: 'enrolled', login: 'none', limit: 1 }).then((r) => r.pagination?.total || 0).catch(() => 0),
      timetableApi.unplacedClasses(currentAcademicYear()).then((r) => r.data || []).catch(() => []),
    ]).then(([o, d, n, u]) => {
      if (cancelled) return;
      setNoLogin(n);
      setUnplaced(u);
      setOverview(o);
      setCounts(d);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const todos = buildTodos(overview, counts, can, noLogin, unplaced);
  const firstName = user?.firstName || 'there';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className={ru.page}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className={ru.title}>Good day, {firstName}</h2>
          <p className={ru.subtitle}>{today}. Search a student, clear today’s list, then jump into common work.</p>
        </div>
      </div>

      <form
        role="search"
        className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(`/registrar/records${q.trim() ? `?search=${encodeURIComponent(q.trim())}` : ''}`);
        }}
      >
        <div className="border-b border-gray-100 px-4 py-3 dark:border-gray-700 sm:px-5">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">Find a student</h3>
          <p className="mt-0.5 text-xs text-gray-500">Name, admission number, class like 6-A, or APAAR ID</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
          <input
            className={`${ru.input} mt-0 min-w-[16rem] flex-1`}
            placeholder="Start typing…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Find a student"
          />
          <button type="submit" className={ru.btnPrimary}>
            Search records
          </button>
        </div>
      </form>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800" aria-labelledby="office-todo">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 dark:border-gray-700 sm:px-5">
          <div>
            <h2 id="office-todo" className="text-sm font-semibold text-gray-900 dark:text-gray-50">
              Needs attention today
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">{loaded ? (todos.length ? `${todos.length} open` : 'All clear') : 'Loading…'}</p>
          </div>
        </div>
        {!loaded ? (
          <p className={`${ru.muted} px-4 py-5 sm:px-5`}>Loading…</p>
        ) : todos.length ? (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {todos.map((t) => (
              <li key={t.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-hidden />
                  <span className="text-sm text-gray-800 dark:text-gray-100">{t.text}</span>
                </div>
                <Link to={t.to} className={ru.btnSecondary}>
                  {t.action}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-5 text-sm text-gray-500 sm:px-5">Nothing waiting. You’re caught up for now.</p>
        )}
      </section>

      <section aria-labelledby="office-actions" className="space-y-3">
        <div>
          <h2 id="office-actions" className="text-sm font-semibold text-gray-900 dark:text-gray-50">
            Quick actions
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">Common Office tasks</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_ACTIONS.filter((a) => can(a.to)).map((a) => (
            <Link
              key={a.to}
              to={a.to}
              className="group rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-gray-700 dark:bg-gray-800 dark:hover:border-blue-600"
            >
              <span className="block text-sm font-semibold text-gray-900 group-hover:text-blue-700 dark:text-gray-50 dark:group-hover:text-blue-300">
                {a.label}
              </span>
              <span className="mt-1 block text-xs text-gray-500">{a.hint}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="office-today" className="space-y-3">
        <div>
          <h2 id="office-today" className="text-sm font-semibold text-gray-900 dark:text-gray-50">
            The school today
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">Live snapshot across Office modules</p>
        </div>
        <OverviewPanel modules={modules} />
      </section>
    </div>
  );
}

/**
 * The one Office home. School office staff get the school view;
 * department and branch staff keep the registrar summary.
 */
export function OfficeHome() {
  const { user } = useAuth();
  const role = user?.role || '';
  const branchLimited = Boolean((user as { branchAccountId?: string | null } | null)?.branchAccountId);
  if (role === 'admin' || (role === 'registrar' && !branchLimited)) return <SchoolOfficeHome role={role} />;
  return <RegistrarDashboard />;
}

export default OfficeHome;
