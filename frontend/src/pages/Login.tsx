import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import axios from 'axios';
import { BookOpen, MessageCircle, Award, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { InteractiveEyes } from '../components/common/InteractiveEyes';
import FloatingLabelInput from '../components/common/FloatingLabelInput';
import FloatingLabelPasswordInput from '../components/common/FloatingLabelPasswordInput';
import { loginRedirectPath } from '../utils/loginRedirect';
import { getImageUrl } from '../services/api';
import { DEFAULT_BRAND_PRIMARY } from '../utils/brandPalette';
import { API_URL } from '../config';
import { goToSchoolSignIn } from '../services/ssoRedirect';
import { readKeyboardInset, scrollDeltaToRevealField } from '../utils/loginKeyboard';
import '../styles/msTheme.css';

const CREDENTIALS_ERROR = 'Incorrect login details or school selected.';

function messageFromLoginError(err: unknown): string {
  if (!axios.isAxiosError(err)) {
    return CREDENTIALS_ERROR;
  }
  const status = err.response?.status;
  const raw = err.response?.data?.message;
  const code = err.response?.data?.code;
  const apiMessage = typeof raw === 'string' ? raw.trim() : '';

  // Same copy for bad password and wrong school — avoid leaking which failed.
  if (
    code === 'WRONG_SCHOOL' ||
    status === 401 ||
    /invalid credentials/i.test(apiMessage) ||
    /incorrect.*(username|email|password|login|school)/i.test(apiMessage)
  ) {
    return CREDENTIALS_ERROR;
  }

  if (apiMessage) return apiMessage;
  return CREDENTIALS_ERROR;
}

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [keyboardInset, setKeyboardInset] = useState(0);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const errorAlertRef = useRef<HTMLDivElement>(null);
  const { login, loginWithToken, user } = useAuth();
  const { tenant, loading: tenantLoading } = useTenant();
  const logoFallbackUsed = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = loginRedirectPath(location.state, user?.role);

  const brandLogo = tenant?.brand?.logoUrl;
  const primaryLogo = brandLogo
    ? getImageUrl(brandLogo)
    : `${import.meta.env.BASE_URL}assets/MySl8te_logo.png`;
  const fallbackLogo = `${import.meta.env.BASE_URL}assets/MySl8te_logo.png`;
  const [logoSrc, setLogoSrc] = useState(
    `${import.meta.env.BASE_URL}assets/MySl8te_logo.png`
  );
  const wordmark =
    tenant?.brand?.displayName || tenant?.brand?.wordmark || tenant?.name || 'MYSL8TE';
  // Every school starts with the default colour, so only a colour the school picked replaces the theme's.
  const brandColor = tenant?.brand?.primaryColor;
  const schoolColor =
    brandColor && brandColor.toUpperCase() !== DEFAULT_BRAND_PRIMARY ? brandColor : undefined;
  const loginBackground = tenant?.brand?.loginBackgroundUrl
    ? getImageUrl(tenant.brand.loginBackgroundUrl)
    : '';
  const loginTagline = tenant?.brand?.loginTagline?.trim() || '';
  const ssoProviders = (tenant?.authProviders || []).filter(
    (p) => p.authType && p.authType !== 'password'
  );
  const passwordEnabled =
    !tenant?.authProviders?.length ||
    tenant.authProviders.some((p) => p.authType === 'password');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const ssoToken = params.get('ssoToken');
    const ssoError = params.get('ssoError');
    if (ssoError) {
      setError(ssoError);
      return;
    }
    if (!ssoToken) return;

    let cancelled = false;
    const run = async () => {
      setIsLoading(true);
      try {
        const loggedIn = await loginWithToken(ssoToken);
        if (!cancelled) {
          navigate(
            params.get('returnTo') || loginRedirectPath(location.state, loggedIn.role),
            { replace: true }
          );
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'SSO login failed');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [location.search, loginWithToken, navigate, redirectTo, location.state]);

  const startSso = (providerId: string, authType: string) => {
    const apiBase = (API_URL || '').replace(/\/$/, '');
    const path =
      authType === 'saml'
        ? `/api/auth/sso/saml/${providerId}/start`
        : `/api/auth/sso/oidc/${providerId}/start`;
    goToSchoolSignIn(`${apiBase}${path}?returnTo=${encodeURIComponent(redirectTo)}`).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : 'SSO login failed')
    );
  };

  useEffect(() => {
    setLogoSrc(primaryLogo);
  }, [primaryLogo]);

  // iPhone keeps the layout height when the keyboard opens, so the page needs
  // extra space below the form before the password field can scroll above the keypad.
  useEffect(() => {
    const viewport = window.visualViewport;
    const syncInset = () => {
      setKeyboardInset(readKeyboardInset(window.innerHeight, viewport));
    };
    syncInset();
    viewport?.addEventListener('resize', syncInset);
    viewport?.addEventListener('scroll', syncInset);
    window.addEventListener('resize', syncInset);
    return () => {
      viewport?.removeEventListener('resize', syncInset);
      viewport?.removeEventListener('scroll', syncInset);
      window.removeEventListener('resize', syncInset);
    };
  }, []);

  useEffect(() => {
    if (!isEmailFocused && !isPasswordFocused) return;

    const revealFocusedField = () => {
      const field = document.getElementById(isPasswordFocused ? 'password' : 'email-address');
      if (!field) return;
      const viewport = window.visualViewport;
      const visibleTop = viewport?.offsetTop ?? 0;
      const visibleBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const rect = field.getBoundingClientRect();
      const delta = scrollDeltaToRevealField(rect.top, rect.bottom, visibleTop, visibleBottom);
      if (delta !== 0) {
        window.scrollBy({ top: delta, behavior: 'smooth' });
      }
    };

    const timer = window.setTimeout(revealFocusedField, 320);
    window.visualViewport?.addEventListener('resize', revealFocusedField);
    return () => {
      window.clearTimeout(timer);
      window.visualViewport?.removeEventListener('resize', revealFocusedField);
    };
  }, [isEmailFocused, isPasswordFocused, keyboardInset]);

  useEffect(() => {
    if (user) {
      navigate(redirectTo, { replace: true });
    }
  }, [user, navigate, redirectTo]);

  useEffect(() => {
    setEmail('');
    setPassword('');
    // Do not clear `error` here — SSO errors are set in another mount effect.
  }, []);

  useEffect(() => {
    if (!error) return;
    errorAlertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [error]);

  if (tenantLoading) {
    return (
      <div className="ms-theme flex min-h-screen items-center justify-center bg-ms-page text-sm text-ms-muted">
        Loading…
      </div>
    );
  }

  const validateEmail = (emailValue: string) => {
    if (!emailValue) {
      setEmailError('Email is required');
      return false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailValue)) {
      setEmailError('Please enter a valid email address');
      return false;
    }
    setEmailError('');
    return true;
  };

  const validatePassword = (passwordValue: string) => {
    if (!passwordValue) {
      setPasswordError('Password is required');
      return false;
    }
    setPasswordError('');
    return true;
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
    if (emailError) {
      validateEmail(e.target.value);
    }
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPassword(e.target.value);
    if (passwordError) {
      validatePassword(e.target.value);
    }
  };

  const handleEmailBlur = () => {
    validateEmail(email);
    setIsEmailFocused(false);
  };

  const handlePasswordBlur = () => {
    validatePassword(password);
    setIsPasswordFocused(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const isEmailValid = validateEmail(email);
    const isPasswordValid = validatePassword(password);

    if (!isEmailValid || !isPasswordValid) {
      return;
    }

    setIsLoading(true);
    try {
      const loggedIn = await login(email, password);
      navigate(loginRedirectPath(location.state, loggedIn.role), { replace: true });
    } catch (err: unknown) {
      setError(messageFromLoginError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const highlights = [
    {
      Icon: BookOpen,
      title: 'Structured courses',
      desc: 'Modules, pages, and media organized so learners always know what’s next.',
    },
    {
      Icon: MessageCircle,
      title: 'Course discussions',
      desc: 'Threads tied to each class—no lost links or side channels.',
    },
    {
      Icon: Award,
      title: 'Built-in grading',
      desc: 'Assignments and gradebook views for instructors and students.',
    },
  ] as const;

  return (
    <div
      className="ms-theme relative min-h-[100svh] overflow-x-hidden bg-ms-page text-ms-ink"
      style={keyboardInset ? { paddingBottom: keyboardInset } : undefined}
    >
      {loginBackground && (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${loginBackground})` }}
            aria-hidden
          />
          {/* Scrim keeps the sign-in card readable over arbitrary institution photos. */}
          <div
            className="pointer-events-none absolute inset-0 bg-ms-page/80 dark:bg-ms-page/85"
            aria-hidden
          />
        </>
      )}
      {/*
        Mobile: top-align with stable svh (not dvh). Dynamic viewport units resize
        as the iOS keyboard settles, which reflows a centered card on every keystroke.
      */}
      <div className="relative flex min-h-[100svh] items-start justify-center px-4 pb-4 pt-3 sm:px-6 sm:pb-6 sm:pt-5 lg:items-center lg:py-6">
        <div className="flex w-full max-w-6xl flex-col items-stretch justify-center gap-8 lg:flex-row lg:items-center lg:gap-10 xl:gap-14">
          {/* Left column — desktop only */}
          <aside className="order-2 hidden min-w-0 flex-1 flex-col justify-center text-left lg:order-1 lg:flex lg:pr-4 xl:pr-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ms-muted">
              Learning platform
            </p>
            <h2 className="mt-4 max-w-sm text-balance text-2xl font-semibold tracking-tight text-ms-ink xl:text-[1.65rem] xl:leading-snug">
              Everything your cohort needs, without the noise.
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ms-muted">
              Courses, discussions, and grades live together so people spend less time hunting tabs and more time on
              the work that matters.
            </p>

            <ul className="mt-10 max-w-sm space-y-5">
              {highlights.map(({ Icon, title, desc }) => (
                <li key={title} className="flex gap-3.5">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ms-muted" aria-hidden />
                  <div>
                    <p className="text-sm font-medium text-ms-ink">{title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-ms-muted">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>

            <Link
              to="/catalog"
              className="group mt-10 inline-flex items-center gap-2 text-sm font-medium text-ms-ink transition hover:text-ms-accent"
            >
              <span className="border-b border-ms-line transition group-hover:border-ms-accent">
                View course catalog
              </span>
              <ArrowRight className="h-4 w-4 text-ms-muted transition group-hover:translate-x-0.5 group-hover:text-ms-accent" aria-hidden />
            </Link>
          </aside>

          {/* Center — login card */}
          <div className="order-1 w-full shrink-0 lg:order-2 lg:w-[min(100%,400px)]">
            <div className="rounded-2xl border border-ms-line bg-ms-page p-5 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55)] sm:p-6">
            <div className="flex flex-col items-center text-center">
              {/* Logo + eyes: no vertical gap under the image (avoids “dead” space + scroll) */}
              <div className="flex w-full flex-col items-center gap-0">
                <div className="w-full px-1 leading-none">
                  <img
                    src={logoSrc}
                    alt="MySl8te"
                    width={640}
                    height={240}
                    className="mx-auto block h-36 w-auto max-w-full object-contain object-center sm:h-44 md:h-52"
                    decoding="async"
                    onError={() => {
                      if (logoFallbackUsed.current) return;
                      logoFallbackUsed.current = true;
                      setLogoSrc(fallbackLogo);
                    }}
                  />
                </div>
                <div className="-mt-1 flex w-full justify-center sm:-mt-1.5">
                  <div className="origin-center scale-[0.72] opacity-[0.95] sm:scale-[0.76]">
                    <InteractiveEyes
                      isPasswordFocused={isPasswordFocused}
                      isUsernameFocused={isEmailFocused}
                      usernameValue={email}
                      passwordValue={password}
                      hasError={!!error}
                      isLoading={isLoading}
                    />
                  </div>
                </div>
              </div>

              <div
                className="mb-2 mt-1 h-px w-full max-w-[160px] bg-gradient-to-r from-transparent via-ms-line to-transparent"
                aria-hidden
              />

              <h1 className="text-lg font-semibold tracking-tight text-ms-ink sm:text-xl">
                Sign in
              </h1>
              <p className="mt-1 text-xs font-medium uppercase tracking-[0.16em] text-ms-muted">
                {wordmark}
              </p>
              <p className="mt-1">
                <Link
                  to="/find-school"
                  className="text-xs font-medium text-ms-muted underline-offset-2 hover:text-ms-ink hover:underline"
                >
                  Not your school? Find yours
                </Link>
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ms-muted">
                {loginTagline || 'Welcome back.'}
              </p>
            </div>

            <form className="mt-4 space-y-3 sm:mt-5" onSubmit={handleSubmit} noValidate>
              {ssoProviders.length > 0 && (
                <div className="space-y-2">
                  {ssoProviders.map((p) => (
                    <button
                      key={String((p as { _id?: string })._id || p.authType + p.name)}
                      type="button"
                      onClick={() => {
                        const id = (p as { _id?: string })._id;
                        if (!id) return;
                        startSso(id, p.authType);
                      }}
                      className="flex w-full items-center justify-center rounded-xl border border-ms-line bg-ms-page px-4 py-2.5 text-sm font-medium text-ms-ink transition hover:bg-ms-sunk"
                    >
                      Continue with {p.name || p.authType}
                    </button>
                  ))}
                  {passwordEnabled && (
                    <p className="py-1 text-center text-xs uppercase tracking-wide text-ms-muted">or</p>
                  )}
                </div>
              )}

              {passwordEnabled && (
              <div className="space-y-3">
                <FloatingLabelInput
                  ref={emailInputRef}
                  id="email-address"
                  name="email"
                  type="email"
                  label="Email address"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={handleEmailChange}
                  onFocus={() => {
                    setIsEmailFocused(true);
                    setIsPasswordFocused(false);
                  }}
                  onBlur={handleEmailBlur}
                  error={emailError}
                  enterKeyHint="next"
                />
                <FloatingLabelPasswordInput
                  id="password"
                  name="password"
                  label="Password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={handlePasswordChange}
                  onFocus={() => {
                    setIsPasswordFocused(true);
                    setIsEmailFocused(false);
                  }}
                  onBlur={handlePasswordBlur}
                  error={passwordError}
                  enterKeyHint="done"
                />
                <p className="text-right text-sm">
                  <Link
                    to="/forgot-password"
                    style={schoolColor ? { color: schoolColor } : undefined}
                    className="font-medium text-ms-accent hover:underline"
                  >
                    Forgot password?
                  </Link>
                </p>
              </div>
              )}

              {error && (
                <div
                  ref={errorAlertRef}
                  role="alert"
                  aria-live="assertive"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-100"
                >
                  {error}
                </div>
              )}

              {passwordEnabled && (
                <button
                  type="submit"
                  disabled={isLoading}
                  style={schoolColor ? { backgroundColor: schoolColor, color: '#fff' } : undefined}
                  className="mt-1 w-full rounded-xl bg-ms-accent px-4 py-2.5 text-sm font-semibold text-ms-on-accent shadow-sm transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 sm:py-3"
                >
                  {isLoading ? 'Signing in…' : 'Sign in'}
                </button>
              )}
            </form>
            <p className="mt-4 text-center text-sm text-ms-muted">
              Cannot sign in?{' '}
              <Link to="/help?for=all" style={schoolColor ? { color: schoolColor } : undefined} className="px-0 font-medium text-ms-accent hover:underline">
                Get help
              </Link>
            </p>
            </div>
          </div>

          {/* Right column — desktop only */}
          <aside className="order-3 hidden min-w-0 flex-1 flex-col justify-center text-left lg:flex lg:pl-4 xl:pl-8">
            <figure className="max-w-sm border-l-2 border-ms-line pl-5">
              <blockquote className="text-[15px] leading-relaxed text-ms-ink">
                Sign in once to reach your dashboard, enrolled courses, and calendar. Fewer handoffs, clearer next steps
                for both instructors and students.
              </blockquote>
              <figcaption className="mt-5 text-xs leading-relaxed text-ms-muted">
                Prefer the email your school or instructor used when you were added—your roster updates automatically
                after you access your account.
              </figcaption>
            </figure>
          </aside>
        </div>
      </div>
    </div>
  );
}
