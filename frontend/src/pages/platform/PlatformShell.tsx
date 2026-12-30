import React, { useEffect } from 'react';
import { Link, NavLink, useLocation, useNavigationType } from 'react-router-dom';
import { MobileAppShell } from '../../components/common/MobileAppShell';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import { helpUi } from '../help/helpUi';
import { WaitingCount } from '../help/WaitingCount';
import { PLATFORM_HOME } from '../../utils/loginRedirect';

const LINKS = [
  { to: PLATFORM_HOME, label: 'Home' },
  { to: '/admin/institutions', label: 'Institutions' },
  { to: '/help/desk', label: 'Help desk' },
  { to: '/account', label: 'Account' },
];

/** Header and menu for the MySl8te team's own pages. Phones use the bar at the bottom instead of the row of links. */
export function PlatformShell({ title, back, children }: { title: string; back?: string; children: React.ReactNode }) {
  const { pathname } = useLocation();
  const wentBack = useNavigationType() === 'POP';
  useEffect(() => {
    if (!wentBack) window.scrollTo(0, 0);
  }, [pathname, wentBack]);
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · MySl8te`;
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <MobileAppShell title={title} backButtonPath={back}>
      <div className="ms-theme ms-app ms-app-page min-h-[calc(100dvh-9rem)] bg-ms-page text-ms-ink lg:min-h-dvh">
        <header className="hidden border-b border-ms-line lg:block">
          <div className={`${ms.container} pt-4`}>
            <Link to={PLATFORM_HOME} className="inline-flex min-h-10 items-center gap-3 rounded-md px-0 py-1" aria-label="MySl8te admin home">
              <img src={`${import.meta.env.BASE_URL}assets/Vedanta_logo.png`} alt="" className="h-10 w-auto max-w-[3rem] object-contain" width={200} height={64} />
              <span className="mysl8te-wordmark text-[20px]">MYSL8TE</span>
              <span className="border-l border-ms-line pl-3 text-[17px] font-medium text-ms-muted">Admin</span>
            </Link>
          </div>
          <nav aria-label="MySl8te admin" className={`${ms.container} mt-2 flex gap-x-6`}>
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => helpUi.tab(isActive)}>
                {l.label}
                {l.to === '/help/desk' && (
                  <WaitingCount
                    show={(count) => (
                      <span className="font-semibold tabular-nums text-ms-accent" aria-hidden>
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  />
                )}
              </NavLink>
            ))}
          </nav>
        </header>
        <div className={`${ms.container} pb-16 pt-6 lg:pb-24 lg:pt-12`}>{children}</div>
      </div>
    </MobileAppShell>
  );
}

/** A loading or failed page. Everything else goes in `children`. */
export function LoadState({ error, retry, what }: { error: string; retry: () => void; what: string }) {
  if (!error) return <p className={ms.body}>Loading {what}…</p>;
  return (
    <div>
      <p role="alert" className={helpUi.error}>
        {error}
      </p>
      <button type="button" className={`${ms.btnSecondary} mt-4`} onClick={retry}>
        Try again
      </button>
    </div>
  );
}
