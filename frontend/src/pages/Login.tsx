import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import axios from 'axios';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { loginRedirectPath } from '../utils/loginRedirect';
import { getImageUrl } from '../services/api';
import { DEFAULT_BRAND_PRIMARY } from '../utils/brandPalette';
import { API_URL } from '../config';
import { ms } from '../styles/ms';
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
  const [showPassword, setShowPassword] = useState(false);
  const [failedLogo, setFailedLogo] = useState('');
  const errorAlertRef = useRef<HTMLDivElement>(null);
  const { login, loginWithToken, user } = useAuth();
  const { tenant, loading: tenantLoading } = useTenant();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = loginRedirectPath(location.state, user?.role);

  const brandLogo = tenant?.brand?.logoUrl;
  const logoSrc = brandLogo ? getImageUrl(brandLogo) : '';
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
    window.location.href = `${apiBase}${path}?returnTo=${encodeURIComponent(redirectTo)}`;
  };

  // iOS Safari scrolls the document to keep the caret visible; pin scroll while typing
  // so keyboard chrome cannot nudge the page on each keystroke.
  useEffect(() => {
    if (!isEmailFocused && !isPasswordFocused) return;
    const lockedY = window.scrollY;
    const lockScroll = () => {
      if (window.scrollY !== lockedY) {
        window.scrollTo(0, lockedY);
      }
    };
    window.addEventListener('scroll', lockScroll, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener('resize', lockScroll);
    vv?.addEventListener('scroll', lockScroll);
    return () => {
      window.removeEventListener('scroll', lockScroll);
      vv?.removeEventListener('resize', lockScroll);
      vv?.removeEventListener('scroll', lockScroll);
    };
  }, [isEmailFocused, isPasswordFocused]);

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

  const header = (
    <header className="relative border-b border-ms-line bg-ms-page">
      <div className={`${ms.container} flex items-center justify-between gap-4 py-4`}>
        <Link to="/" className="flex min-h-10 items-center gap-3 rounded-md py-1 pr-2" aria-label="MySl8te home">
          <img
            src={`${import.meta.env.BASE_URL}assets/Vedanta_logo.png`}
            alt=""
            className="block h-10 w-auto max-w-[3rem] shrink-0 object-contain"
            width={200}
            height={64}
            decoding="async"
          />
          <span className="mysl8te-wordmark text-[18px] sm:text-[20px]">MYSL8TE</span>
        </Link>
        <Link to="/catalog" className={ms.btnSecondary}>
          <span className="sm:hidden">Catalog</span>
          <span className="hidden sm:inline">Course catalog</span>
        </Link>
      </div>
    </header>
  );

  if (tenantLoading) {
    return (
      <div className="ms-theme min-h-[100svh] bg-ms-page text-ms-ink">
        {header}
        <p role="status" className={`${ms.body} px-5 pt-16 text-center`}>
          Loading…
        </p>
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

  return (
    // svh, not dvh: dynamic units resize as the iOS keyboard settles and would shift the form while typing.
    <div className="ms-theme relative min-h-[100svh] overflow-x-hidden bg-ms-page text-ms-ink">
      {loginBackground && (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${loginBackground})` }}
            aria-hidden
          />
          {/* Scrim keeps the heading readable over arbitrary institution photos. */}
          <div className="pointer-events-none absolute inset-0 bg-ms-page/85" aria-hidden />
        </>
      )}
      {header}

      <div className="relative mx-auto w-full max-w-[520px] px-5 pb-16 pt-8 sm:px-8 sm:pt-14">
        {logoSrc && failedLogo !== logoSrc && (
          <img
            src={logoSrc}
            alt={wordmark}
            className="mb-6 block h-16 w-auto max-w-full object-contain object-left"
            decoding="async"
            onError={() => setFailedLogo(logoSrc)}
          />
        )}
        <h1 className={ms.h2}>Sign in</h1>
        <p className={`${ms.lead} mt-3 break-words`}>Use your {wordmark} account.</p>
        {loginTagline && <p className={`${ms.body} mt-1 break-words`}>{loginTagline}</p>}

        <div className={`${ms.sheet} mt-8`}>
          <form className="space-y-5 p-5 sm:p-7" onSubmit={handleSubmit} noValidate>
            {ssoProviders.length > 0 && (
              <div className="space-y-3">
                {ssoProviders.map((p) => (
                  <button
                    key={String((p as { _id?: string })._id || p.authType + p.name)}
                    type="button"
                    onClick={() => {
                      const id = (p as { _id?: string })._id;
                      if (!id) return;
                      startSso(id, p.authType);
                    }}
                    className={`${ms.btnSecondary} w-full`}
                  >
                    Continue with {p.name || p.authType}
                  </button>
                ))}
                {passwordEnabled && (
                  <p className={`${ms.small} pt-1 text-center`}>or use your email and password</p>
                )}
              </div>
            )}

            {passwordEnabled && (
              <>
                <div>
                  <label htmlFor="email-address" className={ms.label}>
                    Email address
                  </label>
                  <input
                    id="email-address"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    enterKeyHint="next"
                    required
                    value={email}
                    onChange={handleEmailChange}
                    onFocus={() => {
                      setIsEmailFocused(true);
                      setIsPasswordFocused(false);
                    }}
                    onBlur={handleEmailBlur}
                    aria-invalid={!!emailError}
                    aria-describedby={emailError ? 'email-address-error' : undefined}
                    className={`${ms.input} ${emailError ? ms.inputError : ''}`}
                  />
                  {emailError && (
                    <p id="email-address-error" role="alert" className={ms.fieldError}>
                      {emailError}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="password" className={ms.label}>
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      required
                      value={password}
                      onChange={handlePasswordChange}
                      onFocus={() => {
                        setIsPasswordFocused(true);
                        setIsEmailFocused(false);
                      }}
                      onBlur={handlePasswordBlur}
                      aria-invalid={!!passwordError}
                      aria-describedby={passwordError ? 'password-error' : undefined}
                      className={`${ms.input} !mt-0 pr-12 ${passwordError ? ms.inputError : ''}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-ms-muted transition-colors hover:text-ms-ink"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <EyeOff className="h-5 w-5" aria-hidden />
                      ) : (
                        <Eye className="h-5 w-5" aria-hidden />
                      )}
                    </button>
                  </div>
                  {passwordError && (
                    <p id="password-error" role="alert" className={ms.fieldError}>
                      {passwordError}
                    </p>
                  )}
                  <p className="mt-3">
                    <Link to="/forgot-password" className={ms.link}>
                      Forgot password?
                    </Link>
                  </p>
                </div>
              </>
            )}

            {error && (
              <div ref={errorAlertRef} role="alert" aria-live="assertive" className={ms.alertError}>
                {error}
              </div>
            )}

            {passwordEnabled && (
              <button
                type="submit"
                disabled={isLoading}
                style={schoolColor ? { backgroundColor: schoolColor, color: '#fff' } : undefined}
                className={`${ms.btnPrimary} w-full`}
              >
                {isLoading ? 'Signing in…' : 'Sign in'}
              </button>
            )}
          </form>

          <p className={`${ms.small} border-t border-ms-line px-5 py-4 sm:px-7`}>
            Not your school?{' '}
            <Link to="/find-school" className={ms.link}>
              Find yours
            </Link>
          </p>
        </div>

        <p className={`${ms.small} mt-5`}>Use the email address your school or college has for you.</p>
      </div>
    </div>
  );
}
