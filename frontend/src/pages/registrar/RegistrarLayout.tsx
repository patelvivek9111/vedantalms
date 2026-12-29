import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { MobileAppShell } from '../../components/common/MobileAppShell';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import '../../styles/msTheme.css';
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
  useEffect(() => {
    if (activeGroup) setOpen((o) => ({ ...o, [activeGroup]: true }));
  }, [activeGroup]);

  return (
    <ul className="space-y-0.5">
      <li>
        <NavLink to={OFFICE_HOME.to} className={linkClass} onClick={onNavigate} end>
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
          <li key={g.id} className="pt-1">
            <button
              type="button"
              className={g.id === activeGroup ? ru.sideGroupActive : ru.sideGroup}
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [g.id]: !isOpen }))}
            >
              <span>{g.label}</span>
              <span aria-hidden className={`text-[15px] text-ms-muted transition ${isOpen ? 'rotate-90' : ''}`}>
                ›
              </span>
            </button>
            {isOpen && (
              <ul className="mb-1 ml-2 mt-0.5 space-y-0.5 border-l border-ms-line pl-2">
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
  const current: OfficeItem | undefined = menu.allowed.find((l) => isPathIn(location.pathname, l.to));
  useEffect(() => setMobileOpen(false), [location.pathname]);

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
  const isHome = pageLabel === 'Home';

  return (
    <MobileAppShell title="Office" contentClassName="!bg-transparent">
      <div className={`${ru.shell} print:!min-h-0`}>
        <header className="hidden border-b border-ms-line bg-ms-page lg:block print:!hidden">
          <div className="mx-auto flex max-w-[1440px] items-center gap-4 px-4 py-4 sm:px-6 lg:px-10">
            <Link
              to="/registrar/dashboard"
              className="min-w-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ms-accent"
            >
              <span className="block text-[21px] font-semibold text-ms-ink">Office</span>
              <span className="block text-[15px] text-ms-muted">School administration</span>
            </Link>
            {!isHome && (
              <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 sm:flex">
                <span className="h-5 w-px bg-ms-line" aria-hidden />
                <span className="truncate text-[16px] font-medium text-ms-muted">{pageLabel}</span>
              </nav>
            )}
          </div>
        </header>

        <div className={ru.officeContainer}>
          <div className="lg:hidden print:hidden">
            <button
              type="button"
              className={`${ru.btnSecondary} w-full justify-between`}
              aria-expanded={mobileOpen}
              aria-controls="office-menu-mobile"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span>
                <span className="text-ms-muted">Menu · </span>
                {pageLabel}
              </span>
              <span aria-hidden>{mobileOpen ? '▴' : '▾'}</span>
            </button>
            {mobileOpen && (
              <nav id="office-menu-mobile" aria-label="Office sections" className={`${ru.card} mt-2 !p-2`}>
                <OfficeMenuList groups={menu.groups} pathname={location.pathname} onNavigate={() => setMobileOpen(false)} />
              </nav>
            )}
          </div>

          <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8 print:!block">
            <aside className="hidden lg:block print:!hidden">
              <nav
                aria-label="Office sections"
                className="sticky top-4 overflow-hidden rounded-lg border border-ms-line bg-ms-page"
              >
                <div className="border-b border-ms-line px-4 py-3">
                  <p className="text-[15px] font-medium text-ms-muted">Navigate</p>
                </div>
                <div className="p-2">
                  <OfficeMenuList groups={menu.groups} pathname={location.pathname} />
                </div>
              </nav>
            </aside>
            <main className="min-w-0">{loading ? <p className={ru.muted}>Loading Office…</p> : <Outlet />}</main>
          </div>
        </div>
      </div>
    </MobileAppShell>
  );
}

export default RegistrarLayout;
