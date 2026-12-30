import type { Location } from 'react-router-dom';
import { isPhoneDevice } from './adminPhoneAccess';

/** First page for the MySl8te team. */
export const PLATFORM_HOME = '/admin/platform';

/** Default post-login home by role (teaching dashboard vs admin vs registrar office). */
export function homePathForRole(role: string | undefined | null): string {
  const r = String(role || '').toLowerCase();
  if (r === 'registrar' || r === 'department_admin') return '/registrar';
  if (r === 'platform_admin') return PLATFORM_HOME;
  if (r === 'admin') return '/dashboard';
  if (r === 'parent') return '/parent';
  if (r === 'accountant') return '/fees';
  return '/dashboard';
}

/** Phone home: registrar office needs a computer, so Inbox is the phone landing page. */
export function sessionHomePath(role: string | undefined | null): string {
  const r = String(role || '').toLowerCase();
  if (isPhoneDevice() && (r === 'registrar' || r === 'department_admin')) return '/inbox';
  return homePathForRole(role);
}

/** Parents and accountants have their own one-screen apps, without the bar at the bottom of the LMS. */
export const hasOwnApp = (role: string | undefined | null): boolean => ['parent', 'accountant'].includes(String(role));

/** Help pages are open to everyone, signed in or not. */
export const isHelpPath = (pathname: string): boolean => pathname === '/help' || pathname.startsWith('/help/');

/** Paths a platform_admin may use (tenant boss — not school LMS). */
export function isPlatformAdminAllowedPath(pathname: string): boolean {
  return (
    pathname === PLATFORM_HOME ||
    pathname.startsWith('/admin/institutions') ||
    pathname.startsWith('/account') ||
    pathname === '/login' ||
    isHelpPath(pathname) ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password')
  );
}

/** Paths a parent may use: the parent app, their own account, and sign-in pages. */
export function isParentAllowedPath(pathname: string): boolean {
  return (
    pathname === '/parent' ||
    pathname.startsWith('/parent/') ||
    pathname.startsWith('/account') ||
    pathname === '/login' ||
    isHelpPath(pathname) ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname.startsWith('/verify/') ||
    pathname.startsWith('/accept-invite') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password')
  );
}

/** Paths an accountant may use: the fees desk, their own account, and sign-in pages. */
export function isAccountantAllowedPath(pathname: string): boolean {
  return (
    pathname === '/fees' ||
    pathname.startsWith('/fees/') ||
    pathname.startsWith('/account') ||
    pathname === '/login' ||
    isHelpPath(pathname) ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname.startsWith('/verify/') ||
    pathname.startsWith('/accept-invite') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password')
  );
}

function roleCanAccessPath(role: string | undefined | null, pathname: string): boolean {
  const r = String(role || '').toLowerCase();
  if (r === 'platform_admin') {
    return isPlatformAdminAllowedPath(pathname);
  }
  if (r === 'parent') {
    return isParentAllowedPath(pathname);
  }
  if (r === 'accountant') {
    return isAccountantAllowedPath(pathname);
  }
  if (pathname === PLATFORM_HOME || pathname.startsWith('/admin/institutions')) {
    return false;
  }
  if (pathname.startsWith('/admin')) {
    return r === 'admin';
  }
  if (pathname.startsWith('/registrar')) {
    return ['admin', 'registrar', 'department_admin'].includes(r);
  }
  if (pathname.startsWith('/teacher/')) {
    return r === 'teacher' || r === 'admin';
  }
  if (pathname.startsWith('/reports/transcript')) {
    return r === 'student' || r === 'admin';
  }
  return true;
}

/** After login, return to the protected route the user tried to open (or role home). */
export function loginRedirectPath(state: unknown, role?: string | null): string {
  const from = (state as { from?: Pick<Location, 'pathname' | 'search' | 'hash'> })?.from;
  if (!from?.pathname?.startsWith('/') || from.pathname.startsWith('//')) {
    return sessionHomePath(role);
  }
  if (!roleCanAccessPath(role, from.pathname)) {
    return sessionHomePath(role);
  }
  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`;
}
