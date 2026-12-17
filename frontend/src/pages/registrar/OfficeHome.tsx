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

type DashboardCounts = {
  activeHolds: number;
  sisErrors: number;
  gradeStatus: { unfinalized: number };
};

type Todo = { key: string; text: string; to: string; action: string };

/** Things that need someone today, worked out from the overview and the registrar counts. Only non-zero ones show. */
function buildTodos(o: Overview | null, d: DashboardCounts | null, can: (to: string) => boolean, noLogin = 0): Todo[] {
  const todos: Todo[] = [];
  const a = o?.attendance?.today;
  if (a && a.classesTotal > a.classesMarked) {
    const left = a.classesTotal - a.classesMarked;
    todos.push({
      key: 'registers',
      text: `${left} class${left === 1 ? '' : 'es'} still to mark attendance today${a.notMarked.length ? ` (${a.notMarked.slice(0, 4).join(', ')}${a.notMarked.length > 4 ? '…' : ''})` : ''}`,
      to: '/registrar/attendance',
      action: 'See attendance',
    });
  }
  const st = o?.admissions?.stages || {};
  const waiting = (st.applied || 0) + (st.under_review || 0) + (st.test_scheduled || 0);
  if (waiting > 0) {
    todos.push({ key: 'admissions', text: `${waiting} admission application${waiting === 1 ? '' : 's'} waiting for a decision`, to: '/registrar/admissions', action: 'Review' });
  }
  if (o?.money && o.money.overdueStudents > 0) {
    todos.push({
      key: 'fees',
      text: `${o.money.overdueStudents} student${o.money.overdueStudents === 1 ? '' : 's'} with overdue fees (${inr(o.money.overdue)})`,
      to: '/registrar/fees',
      action: 'Follow up',
    });
  }
  if (o?.welfare && o.welfare.seriousOpen > 0) {
    todos.push({ key: 'welfare', text: `${o.welfare.seriousOpen} serious welfare concern${o.welfare.seriousOpen === 1 ? '' : 's'} open`, to: '/registrar/welfare', action: 'Open' });
  }
  if (d && d.gradeStatus.unfinalized > 0) {
    todos.push({ key: 'grades', text: `${d.gradeStatus.unfinalized} course${d.gradeStatus.unfinalized === 1 ? '' : 's'} with grades not yet signed off`, to: '/registrar/grades', action: 'Sign off' });
  }
  if (d && d.sisErrors > 0) {
    todos.push({ key: 'sis', text: `${d.sisErrors} imported row${d.sisErrors === 1 ? '' : 's'} need checking`, to: '/registrar/sis', action: 'Check' });
  }
  if (noLogin > 0) {
    todos.push({ key: 'logins', text: `${noLogin} enrolled student${noLogin === 1 ? ' has' : 's have'} no login linked to their record`, to: '/registrar/records?login=none', action: 'Link logins' });
  }
  return todos.filter((t) => can(t.to.split('?')[0]));
}

const QUICK_ACTIONS: { to: string; label: string; hint: string }[] = [
  { to: '/registrar/records', label: 'Add or find a student', hint: 'Student records' },
  { to: '/registrar/admissions', label: 'New admission', hint: 'Admissions' },
  { to: '/registrar/fees', label: 'Collect a fee', hint: 'Fees' },
  { to: '/registrar/attendance', label: 'Attendance today', hint: 'Attendance' },
  { to: '/registrar/circulars', label: 'Send a notice', hint: 'Notices' },
  { to: '/registrar/certificates', label: 'Issue a certificate', hint: 'Certificates' },
];

/** Office home for the school office: find a student, today's to-dos, and the day at a glance. */
function SchoolOfficeHome({ role }: { role: string }) {
  const navigate = useNavigate();
  const { flags, modules } = useRegistrarMode();
  const [q, setQ] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [noLogin, setNoLogin] = useState(0);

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
    ]).then(([o, d, n]) => {
      if (cancelled) return;
      setNoLogin(n);
      setOverview(o);
      setCounts(d);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const todos = buildTodos(overview, counts, can, noLogin);

  return (
    <div className={ru.page}>
      <form
        role="search"
        className={`${ru.card} flex flex-wrap items-end gap-2`}
        onSubmit={(e) => {
          e.preventDefault();
          navigate(`/registrar/records${q.trim() ? `?search=${encodeURIComponent(q.trim())}` : ''}`);
        }}
      >
        <label className={`${ru.label} min-w-[220px] flex-1`}>
          Find a student
          <input className={ru.input} placeholder="Name, admission number or APAAR ID" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="submit" className={ru.btnPrimary}>
          Search
        </button>
      </form>

      <section className={ru.card} aria-labelledby="office-todo">
        <h2 id="office-todo" className={ru.cardTitle}>
          Needs attention today
        </h2>
        {!loaded ? (
          <p className={`${ru.muted} mt-2`}>Loading…</p>
        ) : todos.length ? (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {todos.map((t) => (
              <li key={t.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="text-slate-800 dark:text-slate-100">{t.text}</span>
                <Link to={t.to} className={ru.btnSecondary}>
                  {t.action}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${ru.muted} mt-2`}>Nothing waiting. All caught up.</p>
        )}
      </section>

      <section aria-labelledby="office-actions">
        <h2 id="office-actions" className={ru.sectionTitle}>
          Quick actions
        </h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_ACTIONS.filter((a) => can(a.to)).map((a) => (
            <Link key={a.to} to={a.to} className={`${ru.card} block transition hover:border-sky-300 hover:shadow-md sm:p-4`}>
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-50">{a.label}</span>
              <span className={`${ru.muted} text-xs`}>{a.hint}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="office-today">
        <h2 id="office-today" className={ru.sectionTitle}>
          The school today
        </h2>
        <OverviewPanel modules={modules} />
      </section>
    </div>
  );
}

/**
 * The one Office home. School office staff (admin and full-school registrar) get the school view;
 * department and branch staff, who work on course enrolments and grades, keep the registrar summary.
 */
export function OfficeHome() {
  const { user } = useAuth();
  const role = user?.role || '';
  const branchLimited = Boolean((user as { branchAccountId?: string | null } | null)?.branchAccountId);
  if (role === 'admin' || (role === 'registrar' && !branchLimited)) return <SchoolOfficeHome role={role} />;
  return <RegistrarDashboard />;
}

export default OfficeHome;
