import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Search } from 'lucide-react';
import {
  getInstitutionByCode,
  schoolLoginHref,
  searchInstitutions,
  type PublicInstitution,
} from '../services/institutionDirectory';
import { getStoredInstitutionCode, setStoredInstitutionCode } from '../utils/institutionSession';
import { getImageUrl } from '../services/api';

/** Theme Editor logo when set; otherwise UI shows Building2. */
function schoolLogoSrc(school: PublicInstitution): string | null {
  const brandLogo = school.brand?.logoUrl?.trim();
  return brandLogo ? getImageUrl(brandLogo) : null;
}

/**
 * Canvas-style “Find your school” gateway.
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

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-100 px-4 py-10 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 sm:px-6">
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-8 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">MYSL8TE</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 sm:text-3xl">
            Find your school
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Sign-in is per institution — just like Canvas. Search for your school, then continue to its login.
          </p>
        </div>

        <label className="relative block">
          <span className="sr-only">Search for your school</span>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="School name or code"
            autoFocus
            className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none ring-indigo-500/30 placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </label>

        <div className="mt-4 min-h-[12rem]">
          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}
          {!error && query.trim().length > 0 && query.trim().length < 2 && (
            <p className="px-1 text-sm text-slate-500">Type at least 2 characters.</p>
          )}
          {loading && <p className="px-1 text-sm text-slate-500">Searching…</p>}
          {!loading && query.trim().length >= 2 && results.length === 0 && !error && (
            <p className="px-1 text-sm text-slate-500">No schools matched. Check the name with your instructor.</p>
          )}

          <ul className="space-y-2">
            {results.map((school) => {
              const label = school.brand?.displayName || school.brand?.wordmark || school.name;
              const logoSrc = schoolLogoSrc(school);
              return (
                <li key={school.code}>
                  <button
                    type="button"
                    onClick={() => void continueToSchool(school)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                      {logoSrc ? (
                        <img
                          src={logoSrc}
                          alt=""
                          className="h-full w-full object-contain p-1"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                            const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                            if (fallback) fallback.style.display = 'flex';
                          }}
                        />
                      ) : null}
                      <span
                        className={`items-center justify-center text-slate-500 ${logoSrc ? 'hidden' : 'flex'}`}
                        aria-hidden
                      >
                        <Building2 className="h-5 w-5" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{label}</div>
                      <div className="truncate text-xs text-slate-500">
                        {school.code}
                        {school.primaryHost ? ` · ${school.primaryHost}` : ''}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="mt-8 text-center text-sm text-slate-500">
          <Link
            to={
              getStoredInstitutionCode()
                ? `/login?account=${encodeURIComponent(getStoredInstitutionCode()!)}`
                : '/login'
            }
            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
};

export default FindSchool;
