import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useBottomNavSwipe } from '../hooks/useBottomNavSwipe';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import MobileTopNav from '../components/common/MobileTopNav';
import SwipeableContainer from '../components/common/SwipeableContainer';
import { CatalogNotice } from '../components/catalog/CatalogNotice';
import { useCatalog } from '../components/catalog/useCatalog';
import {
  CatalogCourse,
  CatalogGroup,
  count,
  courseColor,
  courseStatus,
  courseSummary,
  enrolledLine,
  groupOf,
  instructorName,
  isFull,
  levelName,
  subjectLine,
  subjectOf,
  wordsFor,
} from '../components/catalog/catalogCourse';
import { CATEGORY_LABEL } from './registrar/collegeApi';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

const GROUPS: { id: CatalogGroup; title: string }[] = [
  { id: 'open', title: 'Open courses' },
  { id: 'mine', title: 'Your courses' },
  { id: 'closed', title: 'Closed courses' },
];

type Filter = { key: string; label: string; all: string; values: (course: CatalogCourse) => string[]; name?: (value: string) => string };

const only = (value?: string | number | null) => (value ? [String(value)] : []);

const Catalog: React.FC = () => {
  const { user } = useAuth();
  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();
  const { courses, mode, failed, load } = useCatalog();
  // Search and filters live in the address, so refresh, Back and a shared link keep them.
  const [params, setParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);
  const words = wordsFor(mode);

  const search = params.get('q') ?? '';
  const openOnly = params.get('open') === '1';
  const set = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true }
    );

  const filters: Filter[] = useMemo(
    () => [
      { key: 'level', label: words.level, all: words.allLevels, values: (c) => c.catalog?.levels ?? [], name: levelName },
      { key: 'subject', label: 'Subject', all: 'All subjects', values: (c) => [subjectOf(c)] },
      { key: 'term', label: 'Term', all: 'All terms', values: (c) => only(c.term) },
      { key: 'department', label: 'Department', all: 'All departments', values: (c) => only(c.department) },
      { key: 'type', label: 'Course type', all: 'All course types', values: (c) => only(c.courseType), name: (v) => CATEGORY_LABEL[v] ?? v },
      ...(words.credits
        ? [{ key: 'credits', label: 'Credits', all: 'Any credits', values: (c: CatalogCourse) => only(c.catalog?.creditHours), name: (v: string) => count(Number(v), 'credit') }]
        : []),
    ],
    [words.level, words.allLevels, words.credits]
  );

  // A filter with one choice doesn't narrow anything, so it is left out unless the address uses it.
  const choices = useMemo(
    () =>
      filters
        .map((filter) => {
          const totals = new Map<string, number>();
          for (const course of courses ?? []) for (const v of filter.values(course)) totals.set(v, (totals.get(v) ?? 0) + 1);
          const picked = params.get(filter.key);
          if (picked && !totals.has(picked)) totals.set(picked, 0);
          return { ...filter, totals: [...totals].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })) };
        })
        .filter((filter) => filter.totals.length > 1 || params.get(filter.key)),
    [courses, filters, params]
  );

  const text = search.trim().toLowerCase();
  const shown = (courses ?? [])
    .filter(
      (course) =>
        (!openOnly || groupOf(course, user) === 'open') &&
        filters.every(({ key, values }) => {
          const picked = params.get(key);
          // A course for no class in particular is open to every class.
          return !picked || values(course).includes(picked) || (key === 'level' && !course.catalog?.levels?.length);
        }) &&
        (!text ||
          [course.title, course.catalog?.courseCode, course.catalog?.subject, courseSummary(course), instructorName(course)].some((value) =>
            value?.toLowerCase().includes(text)
          ))
    )
    // Courses with a place come before full ones.
    .sort((a, b) => Number(isFull(a)) - Number(isFull(b)) || a.title.localeCompare(b.title));

  const active = filters.filter(({ key }) => params.get(key)).length + (openOnly ? 1 : 0);
  const clear = () => setParams({}, { replace: true });
  const openTotal = shown.filter((course) => groupOf(course, user) === 'open').length;
  const query = params.toString();

  let content: React.ReactNode;
  if (failed) {
    content = (
      <CatalogNotice role="alert" heading="The catalog didn't load" detail="Check your connection, then try again.">
        <button type="button" onClick={() => void load()} className={ms.btnPrimary}>
          Try again
        </button>
      </CatalogNotice>
    );
  } else if (!courses) {
    content = (
      <div role="status" aria-label="Loading courses" className={`${ms.sheet} divide-y divide-ms-line`}>
        {[1, 2, 3, 4, 5, 6].map((row) => (
          <div key={row} className="animate-pulse space-y-2.5 px-5 py-5 motion-reduce:animate-none sm:px-7">
            <div className="h-5 w-1/3 rounded bg-ms-sunk" />
            <div className="h-4 w-2/3 rounded bg-ms-sunk" />
          </div>
        ))}
      </div>
    );
  } else if (courses.length === 0) {
    content = <CatalogNotice heading="No courses to browse yet" detail="Courses appear here once your institution adds them to the catalog." />;
  } else if (shown.length === 0) {
    content = (
      <CatalogNotice heading="No courses found" detail="Try another word, or clear the search and filters to see every course.">
        <button type="button" onClick={clear} className={ms.btnSecondary}>
          Clear search
        </button>
      </CatalogNotice>
    );
  } else {
    content = (
      <div className="space-y-9">
        {GROUPS.map(({ id, title }) => {
          const rows = shown.filter((course) => groupOf(course, user) === id);
          if (!rows.length) return null;
          return (
            <section key={id} aria-labelledby={`catalog-${id}`}>
              <h2 id={`catalog-${id}`} className={`${ms.h3} mb-3`}>
                {title} <span className="font-normal tabular-nums text-ms-muted">({rows.length})</span>
              </h2>
              <ul aria-labelledby={`catalog-${id}`} className={`${ms.sheet} divide-y divide-ms-line`}>
                {rows.map((course) => {
                  const facts = [
                    course.catalog?.levels?.map(levelName).join(', '),
                    subjectLine(course, words.credits),
                    instructorName(course),
                    course.times,
                  ].filter(Boolean);
                  return (
                    <li key={course._id}>
                      <Link to={`/catalog/${course._id}${query ? `?${query}` : ''}`} className={`${ms.listRow} !items-start sm:!items-center`}>
                        <span aria-hidden className="mt-1 h-10 w-1.5 shrink-0 rounded-full sm:mt-0" style={{ backgroundColor: courseColor(course) }} />
                        <span className="grid min-w-0 flex-1 gap-x-8 gap-y-2 sm:grid-cols-[minmax(0,1fr)_190px] sm:items-center">
                          <span className="min-w-0">
                            <span className="block break-words text-[18px] font-semibold leading-snug text-ms-ink">
                              {course.title}
                              {course.catalog?.courseCode && (
                                <span className="ml-2 text-[15px] font-normal text-ms-muted">{course.catalog.courseCode}</span>
                              )}
                            </span>
                            <span className="mt-0.5 block break-words text-[15px] leading-snug text-ms-muted">{facts.join(' · ')}</span>
                            {courseSummary(course) && (
                              <span className="mt-1.5 line-clamp-1 break-words text-[16px] text-ms-ink">{courseSummary(course)}</span>
                            )}
                          </span>
                          <span className="block text-[15px] leading-snug sm:text-right">
                            <span className={`block font-semibold ${id === 'closed' ? 'text-ms-muted' : 'text-ms-accent'}`}>
                              {courseStatus(course, user)}
                            </span>
                            <span className="block tabular-nums text-ms-muted">{enrolledLine(course)}</span>
                          </span>
                        </span>
                        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-ms-muted sm:mt-0" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <SwipeableContainer
      onSwipeLeft={swipeEnabled ? handleSwipeLeft : undefined}
      onSwipeRight={swipeEnabled ? handleSwipeRight : undefined}
      enabled={swipeEnabled}
      preventScrollInterference
      className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink"
    >
      <MobileTopNav title="Catalog" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
      <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

      <div className="mx-auto w-full max-w-[1240px] px-4 pb-8 pt-[88px] sm:px-8 lg:pt-10">
        <header className="mb-6">
          <h1 className="ms-display hidden text-[44px] lg:block">Course catalog</h1>
          <p className="text-[17px] tabular-nums text-ms-muted lg:mt-3" aria-live="polite">
            {courses?.length ? `${count(shown.length, 'course')}, ${openTotal} open to you` : 'Find a course and join it'}
          </p>
        </header>

        {!failed && Boolean(courses?.length) && (
          <div className="mb-8 space-y-3">
            <div className="flex gap-3">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ms-muted" aria-hidden />
                <input
                  id="catalog-search"
                  type="search"
                  aria-label="Search courses by name, code, subject or teacher"
                  placeholder="Search courses"
                  value={search}
                  onChange={(event) => set('q', event.target.value)}
                  className={ms.searchInput}
                />
              </div>
              <button
                type="button"
                aria-expanded={showFilters}
                aria-controls="catalog-filters"
                onClick={() => setShowFilters((on) => !on)}
                className={`${ms.btnSecondary} shrink-0 gap-2 lg:!hidden`}
              >
                <SlidersHorizontal className="h-5 w-5" aria-hidden />
                <span>
                  Filters{active ? ` (${active})` : ''}
                </span>
              </button>
            </div>
            <div id="catalog-filters" className={`${showFilters ? 'grid' : 'hidden'} gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center`}>
              {choices.map(({ key, label, all, name, totals }) => (
                <select
                  key={key}
                  aria-label={label}
                  value={params.get(key) ?? ''}
                  onChange={(event) => set(key, event.target.value)}
                  className={`${ms.input} !mt-0 cursor-pointer lg:!w-auto lg:max-w-[240px]`}
                >
                  <option value="">{all}</option>
                  {totals.map(([value, total]) => (
                    <option key={value} value={value}>
                      {name ? name(value) : value} ({total})
                    </option>
                  ))}
                </select>
              ))}
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[16px] text-ms-ink lg:px-2">
                <input type="checkbox" checked={openOnly} onChange={(event) => set('open', event.target.checked ? '1' : '')} className="h-4 w-4" />
                Only courses I can join
              </label>
              {(active > 0 || text) && (
                <button type="button" onClick={clear} className={ms.btnSecondary}>
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {content}
      </div>
    </SwipeableContainer>
  );
};

export default Catalog;
