import React, { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getStoredInstitutionCode } from '../../utils/institutionSession';
import { hasOwnApp, PLATFORM_HOME, sessionHomePath } from '../../utils/loginRedirect';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import { helpUi } from './helpUi';
import { pageBeforeHelp } from './cameFrom';
import { canUseDesk, WaitingCount } from './WaitingCount';

/** Header and navigation shared by every help page, for visitors and signed-in people. */
export function HelpLayout() {
  const { user } = useAuth();
  const { pathname, hash } = useLocation();
  const main = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const lastPath = useRef(pathname);

  // On a phone the tabs scroll sideways, so bring the current one into view.
  useEffect(() => {
    const row = nav.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && current) row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  // Arriving from a long page elsewhere would otherwise open this one part-way down.
  const arrivedByLink = useRef(useNavigationType() !== 'POP' && !hash);
  useEffect(() => {
    if (arrivedByLink.current) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (hash) return;
    window.scrollTo(0, 0);
    // Screen readers start at the new page's heading instead of staying on the old link.
    main.current?.focus({ preventScroll: true });
  }, [pathname, hash]);

  const code = getStoredInstitutionCode();
  const signIn = code ? `/login?account=${encodeURIComponent(code)}` : '/find-school';
  const platform = user?.role === 'platform_admin';
  const links = [
    // Phones have these in the bar at the bottom.
    ...(platform
      ? [
          { to: PLATFORM_HOME, label: 'Home', short: 'Home', wide: true },
          { to: '/admin/institutions', label: 'Institutions', short: 'Institutions', wide: true },
        ]
      : []),
    ...(canUseDesk(user?.role) ? [{ to: '/help/desk', label: 'Help desk', short: 'Help desk' }] : []),
    { to: '/help/contact', label: 'Contact support', short: 'Contact' },
    ...(user && !platform ? [{ to: '/help/requests', label: 'Your requests', short: 'Requests' }] : []),
    { to: '/help/status', label: 'Service status', short: 'Status' },
    { to: '/help', label: 'Guides', short: 'Guides', end: true },
  ].filter((l) => !(platform && l.to === '/help/contact'));

  return (
    <div className={`ms-theme flex min-h-dvh flex-1 flex-col bg-ms-page text-ms-ink ${user ? 'ms-app ms-app-page' : ''}`}>
      <header className="border-b border-ms-line print:hidden">
        <div className={`${ms.container} flex items-center justify-between gap-4 pt-4`}>
          <Link to="/help" className="flex min-h-10 min-w-0 items-center gap-2 rounded-md px-0 py-1 sm:gap-3 sm:pr-2" aria-label="MySl8te help">
            <img
              src={`${import.meta.env.BASE_URL}assets/Vedanta_logo.png`}
              alt=""
              className="block h-10 w-auto max-w-[3rem] shrink-0 object-contain"
              width={200}
              height={64}
              decoding="async"
            />
            <span className="mysl8te-wordmark text-[18px] max-[359px]:hidden sm:text-[20px]">MYSL8TE</span>
            <span className="border-l border-ms-line pl-2 text-[17px] sm:pl-3 font-medium text-ms-muted">Help</span>
          </Link>
          {!user && (
            <Link to={signIn} className={`${ms.btnSecondary} shrink-0 whitespace-nowrap`}>
              Sign in
            </Link>
          )}
          {/* Everyone else goes back with the bar at the bottom of the screen. */}
          {user && hasOwnApp(user.role) && (
            <Link to={pageBeforeHelp() || sessionHomePath(user.role)} className={`${ms.btnSecondary} shrink-0 whitespace-nowrap`}>
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">Back to MySl8te</span>
            </Link>
          )}
        </div>
        <nav ref={nav} aria-label="Help" className={`relative ${ms.container} mt-2 flex gap-x-5 sm:gap-x-6 ${helpUi.sideScroll}`}>
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                `${helpUi.tab(isActive || (l.to === '/help' && pathname.startsWith('/help/articles')))} ${'wide' in l && l.wide ? 'max-lg:hidden' : ''}`
              }
            >
              <span className="sm:hidden" aria-hidden>
                {l.short}
              </span>
              <span className="max-sm:sr-only">{l.label}</span>
              {l.to === '/help/desk' && (
                <WaitingCount
                  show={(count) => (
                    <span className="ml-1.5 font-semibold tabular-nums text-ms-accent" aria-hidden>
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                />
              )}
            </NavLink>
          ))}
        </nav>
      </header>
      <div ref={main} tabIndex={-1} className={`${ms.container} flex-1 pb-20 pt-8 outline-none sm:pt-12 print:pt-0`}>
        <Outlet />
      </div>
    </div>
  );
}

export function useTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · MySl8te Help`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
