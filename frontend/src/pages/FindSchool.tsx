import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, ChevronRight, Search } from 'lucide-react';
import {
  getInstitutionByCode,
  schoolLoginHref,
  searchInstitutions,
  type PublicInstitution,
} from '../services/institutionDirectory';
import { getStoredInstitutionCode, setStoredInstitutionCode } from '../utils/institutionSession';
import { getImageUrl } from '../services/api';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

/** Theme Editor logo when set; otherwise UI shows Building2. */
function schoolLogoSrc(school: PublicInstitution): string | null {
  const brandLogo = school.brand?.logoUrl?.trim();
  return brandLogo ? getImageUrl(brandLogo) : null;
}

/**
 * “Find your school” gateway.
 * Marketing hosts land here before any school-branded login.
 */
const FindSchool: React.FC = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicInstitution[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await searchInstitutions(q);
        if (!cancelled) setResults(data);
      } catch {
        if (!cancelled) {
          setResults([]);
          setError('Could not search schools. Try again.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const continueToSchool = async (institution: PublicInstitution) => {
    setStoredInstitutionCode(institution.code);
    // Refresh payload so loginPath / cross-host URL are authoritative.
    const fresh = (await getInstitutionByCode(institution.code)) || institution;
    const href = schoolLoginHref(fresh);
    if (href.startsWith('http://') || href.startsWith('https://')) {
      window.location.assign(href);
      return;
    }
    navigate(href);
  };

  const typedLength = query.trim().length;

  return (
    <div className="ms-theme flex min-h-dvh flex-1 flex-col bg-ms-sunk text-ms-ink">
      <header className="ms-field bg-ms-field text-ms-on-field">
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
          <Link
            to={
              getStoredInstitutionCode()
                ? `/login?account=${encodeURIComponent(getStoredInstitutionCode()!)}`
                : '/login'
            }
            className={ms.btnOnField}
          >
            <span className="sm:hidden">Sign in</span>
            <span className="hidden sm:inline">Back to sign in</span>
          </Link>
        </div>
      </header>

      {/* The band runs on behind the top of the sheet. */}
      <div className="ms-field bg-ms-field pb-28 pt-8 text-ms-on-field sm:pb-32 sm:pt-14">
        <div className="mx-auto w-full max-w-[720px] px-5 sm:px-8">
          <h1 className={ms.h2}>Find your school</h1>
          <p className="mt-3 text-[18px] leading-[1.5] text-ms-on-field-muted">
            Search for your school or college to open its sign-in page.
          </p>
        </div>
      </div>

      <div className="mx-auto -mt-20 w-full max-w-[720px] px-5 pb-16 sm:px-8">
        <div className={ms.sheet}>
          <div className="p-5 sm:p-7">
            <label htmlFor="school-search" className={ms.label}>
              School or college
            </label>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ms-muted"
                aria-hidden
              />
              <input
                id="school-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name or code"
                autoFocus
                autoComplete="off"
                className={ms.searchInput}
              />
            </div>
          </div>

          <div className="border-t border-ms-line" aria-live="polite">
            {error && (
              <p className="px-5 py-5 text-[16px] font-medium text-red-700 dark:text-red-300 sm:px-7">{error}</p>
            )}
            {!error && typedLength === 0 && (
              <p className={`${ms.small} px-5 py-5 sm:px-7`}>
                Not sure what to type? Your teacher or school office can give you the name or code.
              </p>
            )}
            {!error && typedLength === 1 && (
              <p className={`${ms.small} px-5 py-5 sm:px-7`}>Type at least 2 characters.</p>
            )}
            {loading && <p className={`${ms.small} px-5 py-5 sm:px-7`}>Searching…</p>}
            {!loading && typedLength >= 2 && results.length === 0 && !error && (
              <p className={`${ms.small} px-5 py-5 sm:px-7`}>
                No schools matched. Check the name or code with your teacher or school office.
              </p>
            )}

            <ul className={loading && results.length > 0 ? 'border-t border-ms-line' : undefined}>
              {results.map((school) => {
                const label = school.brand?.displayName || school.brand?.wordmark || school.name;
                const logoSrc = schoolLogoSrc(school);
                return (
                  <li key={school.code} className="border-b border-ms-line last:border-0">
                    <button type="button" onClick={() => void continueToSchool(school)} className={`${ms.listRow} group`}>
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden">
                        {logoSrc ? (
                          <img
                            src={logoSrc}
                            alt=""
                            className="h-full w-full object-contain"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                              const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                              if (fallback) fallback.style.display = 'flex';
                            }}
                          />
                        ) : null}
                        <span
                          className={`items-center justify-center text-ms-muted ${logoSrc ? 'hidden' : 'flex'}`}
                          aria-hidden
                        >
                          <Building2 className="h-6 w-6" strokeWidth={1.75} />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[17px] font-semibold leading-snug text-ms-ink">{label}</span>
                        <span className="block break-words text-[15px] leading-normal text-ms-muted">
                          {school.code}
                          {school.primaryHost ? ` · ${school.primaryHost}` : ''}
                        </span>
                      </span>
                      <ChevronRight
                        className="h-5 w-5 shrink-0 text-ms-muted transition-colors group-hover:text-ms-accent"
                        aria-hidden
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FindSchool;
