import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { insightsApi, inr, type Overview } from './insightsApi';
import { registrarGet } from './registrarApi';
import { RegistrarDashboard } from './RegistrarDashboard';
import { ru } from './registrarUi';
import { helpApi } from '../help/helpApi';
import { ms } from '../../styles/ms';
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
  unplaced: { label: string; studentCount: number }[] = [],
  help: { open: number; late: number } | null = null,
  leftAccess = 0
): Todo[] {
  const todos: Todo[] = [];
  if (help && help.open > 0) {
    todos.push({
      key: 'help-desk',
      text: `${help.open} help request${help.open === 1 ? '' : 's'} waiting for a reply${help.late ? `, ${help.late} late` : ''}`,
      to: '/help/desk',
      action: 'Answer',
    });
  }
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
  if (leftAccess > 0) {
    todos.push({
      key: 'left-access',
      text: `${leftAccess} student${leftAccess === 1 ? '' : 's'} who left can still sign in`,
      to: '/registrar/records?login=left',
      action: 'See who',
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

type Tile = { to: string; page: string; label: string; hint: string };
const tiles = (isAdmin: boolean): Tile[] => [
  { to: '/registrar/admissions', page: '/registrar/admissions', label: 'Admit a new student', hint: 'Enquiry to first day' },
  isAdmin
    ? { to: '/registrar/fees?tab=collect', page: '/registrar/fees', label: 'Collect a payment', hint: 'Cash, cheque or UPI, with a receipt' }
    : { to: '/registrar/fees', page: '/registrar/fees', label: 'Check fees', hint: 'Bills and what is still due' },
  { to: '/registrar/certificates', page: '/registrar/certificates', label: 'Issue a certificate', hint: 'Bonafide, character, migration' },
  { to: '/registrar/records?job=class', page: '/registrar/records', label: 'Move a student', hint: 'Change class or section' },
  { to: '/registrar/circulars?tab=write', page: '/registrar/circulars', label: 'Send a notice', hint: 'To parents, staff or a class' },
  { to: '/registrar/records?job=leaving', page: '/registrar/records', label: 'A student is leaving', hint: 'Dues, certificate, close record' },
];

function SchoolOfficeHome({ role }: { role: string }) {
  const { flags, modules } = useRegistrarMode();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [noLogin, setNoLogin] = useState(0);
  const [leftAccess, setLeftAccess] = useState(0);
  const [help, setHelp] = useState<{ open: number; late: number } | null>(null);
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
      sisPeople.list({ login: 'left', limit: 1 }).then((r) => r.pagination?.total || 0).catch(() => 0),
      timetableApi.unplacedClasses(currentAcademicYear()).then((r) => r.data || []).catch(() => []),
      helpApi.desk({}).then(({ counts: c }) => ({ open: c.open ?? 0, late: c.late ?? 0 })).catch(() => null),
    ]).then(([o, d, n, l, u, h]) => {
      if (cancelled) return;
      setNoLogin(n);
      setLeftAccess(l);
      setUnplaced(u);
      setHelp(h);
      setOverview(o);
      setCounts(d);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const todos = buildTodos(overview, counts, can, noLogin, unplaced, help, leftAccess);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className={ru.page}>
      <section aria-labelledby="office-jobs">
        <p className="text-[16px] text-ms-muted">{today}</p>
        <h2 id="office-jobs" className="ms-display mt-2 text-[36px] leading-none text-ms-ink">
          What do you need to do?
        </h2>
        <ul className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
          {tiles(role === 'admin')
            .filter((t) => can(t.page))
            .map((t) => (
              <li key={t.label}>
                <Link to={t.to} className="block h-full rounded-lg border border-ms-line bg-ms-page p-4 transition-colors hover:border-ms-accent hover:bg-ms-sunk">
                  <span className="block text-[17px] font-semibold text-ms-ink">{t.label}</span>
                  <span className="mt-1 block text-[15px] text-ms-muted">{t.hint}</span>
                </Link>
              </li>
            ))}
        </ul>
      </section>

      <section aria-labelledby="office-todo">
        <h2 id="office-todo" className="mb-3 text-[21px] font-semibold text-ms-ink">
          Waiting for you
        </h2>
        <div className={ms.sheet}>
          {!loaded ? (
            <p className={`${ru.muted} px-4 py-5 sm:px-5`}>Loading…</p>
          ) : todos.length ? (
            <ul className="divide-y divide-ms-line">
              {todos.map((t) => (
                <li key={t.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
                  <span className="min-w-0 text-[16px] text-ms-ink">{t.text}</span>
                  <Link to={t.to} className={ru.btnSecondary}>
                    {t.action}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-5 text-[16px] text-ms-muted sm:px-5">Nothing waiting. You’re caught up for now.</p>
          )}
        </div>
      </section>

      {can('/registrar/overview') && (
        <p className={ru.muted}>
          Student numbers, attendance and fee totals are in{' '}
          <Link className={ru.link} to="/registrar/overview">
            School overview
          </Link>
          .
        </p>
      )}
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
