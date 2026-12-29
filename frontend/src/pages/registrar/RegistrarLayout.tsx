import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { MobileAppShell } from '../../components/common/MobileAppShell';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import '../../styles/msTheme.css';
import { useRegistrarMode } from './useRegistrarMode';
import { areaFor, buildOfficeMenu, isPathIn, OFFICE_HOME, type OfficeItem, type OfficeMenu } from './officeNav';
import { OfficeSearch } from './OfficeSearch';

/** Detail pages that open from a list and are not menu items themselves. */
const DETAIL_PREFIXES = ['/registrar/students/', '/registrar/records/', '/registrar/admissions/'];

function linkClass({ isActive }: { isActive: boolean }) {
  return isActive ? ru.sideLinkActive : ru.sideLink;
}

function OfficeMenuList({ menu, activeArea, onNavigate }: { menu: OfficeMenu; activeArea?: string; onNavigate?: () => void }) {
  return (
    <div className="space-y-4">
      {menu.sets.map((set, i) => (
        <div key={set.id}>
          <p id={`office-set-${set.id}`} className="px-3 pb-1 text-[15px] text-ms-muted">
            {set.label}
          </p>
          <ul aria-labelledby={`office-set-${set.id}`} className="space-y-0.5">
            {i === 0 && (
              <li>
                <NavLink to={OFFICE_HOME.to} className={linkClass} onClick={onNavigate} end>
                  Home
                </NavLink>
              </li>
            )}
            {set.areas.map((area) => (
              <li key={area.id}>
                <Link
                  to={area.items[0].to}
                  className={linkClass({ isActive: area.id === activeArea })}
                  aria-current={area.id === activeArea ? 'page' : undefined}
                  onClick={onNavigate}
                >
                  {area.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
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

  const area = areaFor(menu, location.pathname);
  const pageLabel = area ? area.label : 'Home';
  /** Links to the other pages of this part of the Office. Left out on one student's or applicant's page. */
  const siblings = area && area.items.length > 1 && !DETAIL_PREFIXES.some((p) => location.pathname.startsWith(p)) ? area.items : [];

  return (
    <MobileAppShell title="Office" contentClassName="!bg-transparent">
      <div className={`${ru.shell} print:!min-h-0`}>
        <header className="border-b border-ms-line bg-ms-page print:!hidden">
          <div className="mx-auto flex max-w-[1440px] items-center gap-8 px-4 py-3 sm:px-6 lg:px-10">
            <Link
              to="/registrar/dashboard"
              className="hidden shrink-0 rounded-md text-[21px] font-semibold text-ms-ink outline-none focus-visible:ring-2 focus-visible:ring-ms-accent lg:block"
            >
              Office
            </Link>
            <OfficeSearch menu={menu} role={role} />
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
                <OfficeMenuList menu={menu} activeArea={area?.id} onNavigate={() => setMobileOpen(false)} />
              </nav>
            )}
          </div>

          <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8 print:!block">
            <aside className="hidden lg:block print:!hidden">
              <nav aria-label="Office sections">
                <OfficeMenuList menu={menu} activeArea={area?.id} />
              </nav>
            </aside>
            <main className="min-w-0">
              {!loading && siblings.length > 0 && (
                <nav aria-label={area!.label} className="mb-5 flex gap-2 overflow-x-auto print:hidden">
                  {siblings.map((i) => (
                    <NavLink
                      key={i.id}
                      to={i.to}
                      className={({ isActive }) =>
                        `shrink-0 rounded-full border px-4 py-2 text-[15px] font-medium focus-visible:-outline-offset-2 ${isActive ? 'border-ms-accent bg-ms-accent text-ms-on-accent' : 'border-ms-line text-ms-ink hover:bg-ms-sunk'}`
                      }
                    >
                      {i.label}
                    </NavLink>
                  ))}
                </nav>
              )}
              {/* Keyed by address: search can go from one student straight to another, and nothing typed for the first may carry over. */}
              {loading ? <p className={ru.muted}>Loading Office…</p> : <Outlet key={location.pathname} />}
            </main>
          </div>
        </div>
      </div>
    </MobileAppShell>
  );
}

export default RegistrarLayout;
