import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { MobileAppShell } from '../../components/common/MobileAppShell';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import { useRegistrarMode } from './useRegistrarMode';
import { buildOfficeMenu, isPathIn, OFFICE_HOME, type OfficeGroup, type OfficeItem } from './officeNav';

/** Detail pages that open from a list and are not menu items themselves. */
const DETAIL_PREFIXES = ['/registrar/students/', '/registrar/records/', '/registrar/admissions/'];

function linkClass({ isActive }: { isActive: boolean }) {
  return isActive ? ru.sideLinkActive : ru.sideLink;
}

function OfficeMenuList({
  groups,
  pathname,
  onNavigate,
}: {
  groups: OfficeGroup[];
  pathname: string;
  onNavigate?: () => void;
}) {
  const activeGroup = groups.find((g) => g.items.some((i) => isPathIn(pathname, i.to)))?.id;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // The group holding the current page opens by itself; the others stay folded until clicked.
  useEffect(() => {
    if (activeGroup) setOpen((o) => ({ ...o, [activeGroup]: true }));
  }, [activeGroup]);

  return (
    <ul className="space-y-0.5">
      <li>
        <NavLink to={OFFICE_HOME.to} className={linkClass} onClick={onNavigate}>
          Home
        </NavLink>
      </li>
      {groups.map((g) => {
        if (g.items.length === 1) {
          const item = g.items[0];
          return (
            <li key={g.id}>
              <NavLink to={item.to} className={linkClass} onClick={onNavigate}>
                {item.label}
              </NavLink>
            </li>
          );
        }
        const isOpen = Boolean(open[g.id]);
        return (
          <li key={g.id}>
            <button
              type="button"
              className={g.id === activeGroup ? ru.sideGroupActive : ru.sideGroup}
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [g.id]: !isOpen }))}
            >
              <span>{g.label}</span>
              <span aria-hidden className={`text-xs transition ${isOpen ? 'rotate-90' : ''}`}>
                ›
              </span>
            </button>
            {isOpen && (
              <ul className="mb-1 ml-3 mt-0.5 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
                {g.items.map((item) => (
                  <li key={item.id}>
                    <NavLink to={item.to} className={linkClass} onClick={onNavigate}>
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RegistrarLayout() {
  const { user } = useAuth();
  const { flags, modules, loading } = useRegistrarMode();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const role = user?.role || '';
  // Office staff limited to one branch keep the department menu until branch-scoped records exist.
  const branchLimited = role === 'registrar' && Boolean((user as { branchAccountId?: string | null } | null)?.branchAccountId);
  const menu = useMemo(
    () =>
      buildOfficeMenu({
        role: branchLimited ? 'department_admin' : role,
        modeNav: flags.nav,
        modeLabels: flags.navLabels,
        modules,
      }),
    [branchLimited, role, flags, modules]
  );
  const homeTo = role === 'admin' ? '/dashboard' : '/account';
  const homeLabel = role === 'admin' ? 'Admin home' : 'Account';

  const current: OfficeItem | undefined = menu.allowed.find((l) => isPathIn(location.pathname, l.to));
  useEffect(() => setMobileOpen(false), [location.pathname]);

  // A page this person can't use (or one the school switched off) goes back to Office home.
  if (
    !loading &&
    location.pathname.startsWith('/registrar') &&
    location.pathname !== '/registrar' &&
    location.pathname !== '/registrar/' &&
    !current &&
    !DETAIL_PREFIXES.some((p) => location.pathname.startsWith(p))
  ) {
    return <Navigate to="/registrar/dashboard" replace />;
  }

  const pageLabel = current && current.id !== 'dashboard' ? current.label : 'Home';

  return (
    <MobileAppShell title="Office">
      <div className={ru.shell}>
        <div className={ru.officeContainer}>
          <header className={ru.headerRow}>
            <div className="min-w-0">
              <h1 className={ru.title}>Office</h1>
            </div>
            <Link to={homeTo} className={ru.backLink}>
              <span aria-hidden>←</span>
              {homeLabel}
            </Link>
          </header>

          {/* Phones and tablets: one button opens the same grouped menu. */}
          <div className="lg:hidden">
            <button
              type="button"
              className={`${ru.btnSecondary} w-full justify-between`}
              aria-expanded={mobileOpen}
              aria-controls="office-menu-mobile"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span>
                <span className="text-slate-500 dark:text-slate-400">Office menu: </span>
                {pageLabel}
              </span>
              <span aria-hidden>{mobileOpen ? '▴' : '▾'}</span>
            </button>
            {mobileOpen && (
              <nav id="office-menu-mobile" aria-label="Office sections" className={`${ru.card} mt-2 p-2 sm:p-2`}>
                <OfficeMenuList groups={menu.groups} pathname={location.pathname} onNavigate={() => setMobileOpen(false)} />
              </nav>
            )}
          </div>

          <div className="lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-6">
            <nav aria-label="Office sections" className="hidden lg:block">
              <div className={`${ru.card} sticky top-4 p-2 sm:p-2`}>
                <OfficeMenuList groups={menu.groups} pathname={location.pathname} />
              </div>
            </nav>
            <main className="min-w-0">
              <Outlet />
            </main>
          </div>
        </div>
      </div>
    </MobileAppShell>
  );
}

export default RegistrarLayout;
