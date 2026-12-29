import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useBottomNavSwipe } from '../hooks/useBottomNavSwipe';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import MobileTopNav from '../components/common/MobileTopNav';
import SwipeableContainer from '../components/common/SwipeableContainer';
import { CatalogCourseDialog } from '../components/catalog/CatalogCourseDialog';
import {
  CatalogCourse,
  count,
  courseColor,
  courseName,
  courseStatus,
  courseSummary,
  enrolledLine,
  instructorName,
  subjectLine,
  subjectOf,
} from '../components/catalog/catalogCourse';
import { inkOn } from '../utils/brandPalette';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4';

const Catalog: React.FC = () => {
  const { user } = useAuth();
  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();
  const [loaded, setLoaded] = useState<CatalogCourse[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await api.get('/courses/available/browse');
      setLoaded(Array.isArray(data?.data) ? data.data : []);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const courses = useMemo(
    () => loaded && [...loaded].sort((a, b) => a.title.localeCompare(b.title)),
    [loaded]
  );

  const subjects = useMemo(() => {
    const counts = new Map<string, number>();
    for (const course of courses ?? []) {
      const name = subjectOf(course);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [courses]);

  const text = search.trim().toLowerCase();
  // Courses are listed only once someone searches or picks a subject.
  const browsing = Boolean(text || subject);
  const clear = () => {
    setSearch('');
    setSubject('');
  };
  const shown = (courses ?? []).filter(
    (course) =>
      (!subject || subjectOf(course) === subject) &&
      (!text ||
        [course.title, course.catalog?.courseCode, course.catalog?.subject, courseSummary(course), instructorName(course)].some(
          (value) => value?.toLowerCase().includes(text)
        ))
  );
  const open = courses?.find((course) => course._id === openId);

  const change = async (path: 'enroll' | 'unenroll-self' | 'leave-waitlist', done: string, problem: string) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/courses/${openId}/${path}`, {});
      toast.success(path === 'enroll' ? data?.message || done : done);
      await load();
    } catch (error: any) {
      toast.error(error.response?.data?.message || problem);
    } finally {
      setBusy(false);
    }
  };

  const summary =
    courses?.length && browsing
      ? `${count(shown.length, 'course')} found`
      : 'Search for a course, or choose a subject to see its courses';

  const notice = (heading: string, detail: string, action?: React.ReactNode, role?: 'alert') => (
    <div role={role} className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
      <h2 className={ms.h3}>{heading}</h2>
      <p className={`${ms.body} mt-1 max-w-[56ch]`}>{detail}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );

  let content: React.ReactNode;
  if (failed) {
    content = notice(
      "The catalog didn't load",
      'Check your connection, then try again.',
      <button type="button" onClick={() => void load()} className={ms.btnPrimary}>
        Try again
      </button>,
      'alert'
    );
  } else if (!courses) {
    content = (
      <div role="status" aria-label="Loading courses" className={GRID}>
        {[1, 2, 3, 4, 5, 6, 7, 8].map((tile) => (
          <div key={tile} className="animate-pulse overflow-hidden rounded-lg border border-ms-line motion-reduce:animate-none">
            <div className="h-[84px] bg-ms-sunk" />
            <div className="space-y-2.5 p-4">
              <div className="h-5 w-2/3 rounded bg-ms-sunk" />
              <div className="h-4 w-1/2 rounded bg-ms-sunk" />
              <div className="h-4 w-full rounded bg-ms-sunk" />
            </div>
          </div>
        ))}
      </div>
    );
  } else if (courses.length === 0) {
    content = notice('No courses to browse yet', 'Courses appear here once they are published, have dates, and are listed in the catalog.');
  } else if (!browsing) {
    content = (
      <section aria-labelledby="catalog-subjects">
        <h2 id="catalog-subjects" className={`${ms.h3} mb-3`}>
          Subjects
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {subjects.map(([name, total]) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => setSubject(name)}
                className="flex h-full w-full items-center gap-3 rounded-lg border border-ms-line px-4 py-4 text-left transition-colors hover:border-ms-muted hover:bg-ms-sunk"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[17px] font-semibold leading-snug text-ms-ink">{name}</span>
                  <span className="mt-0.5 block text-[15px] tabular-nums text-ms-muted">{count(total, 'course')}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-ms-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  } else if (shown.length === 0) {
    content = notice(
      'No courses found',
      'Try another name, code, instructor or subject.',
      <button type="button" onClick={clear} className={ms.btnSecondary}>
        Clear search
      </button>
    );
  } else {
    content = (
      <ul aria-label="Courses" className={GRID}>
        {shown.map((course) => {
          const name = courseName(course);
          const color = courseColor(course);
          const status = courseStatus(course, user);
          return (
            <li
              key={course._id}
              className="relative flex flex-col overflow-hidden rounded-lg border border-ms-line bg-ms-page transition-colors hover:border-ms-muted"
            >
              <div
                className="flex min-h-[84px] items-end px-4 pb-3 pt-8"
                style={{ backgroundColor: color, color: inkOn(color) }}
              >
                <h2 className="min-w-0">
                  {/* The button covers the whole card, so a click anywhere opens it. */}
                  <button
                    type="button"
                    onClick={() => setOpenId(course._id)}
                    className="!p-0 text-left after:absolute after:inset-0 after:rounded-lg focus-visible:!outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ms-accent"
                  >
                    <span className="ms-display line-clamp-2 break-words text-[24px] !leading-[1.1]">{name}</span>
                  </button>
                </h2>
              </div>
              <div className="flex flex-1 flex-col px-4 pb-4 pt-3 text-[15px] leading-snug text-ms-muted">
                {name !== course.title && (
                  <p className="mb-0.5 line-clamp-2 break-words text-[16px] font-medium text-ms-ink">{course.title}</p>
                )}
                <p className="truncate">{instructorName(course)}</p>
                {subjectLine(course) && <p className="truncate">{subjectLine(course)}</p>}
                {courseSummary(course) && (
                  <p className="mt-2.5 line-clamp-2 break-words text-ms-ink">{courseSummary(course)}</p>
                )}
                <div className="mt-auto flex flex-wrap justify-between gap-x-3 pt-4 tabular-nums">
                  <p>{enrolledLine(course)}</p>
                  {status && <p className="font-semibold text-ms-ink">{status}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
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

      <div className="mx-auto w-full max-w-[1440px] px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <header className="mb-6">
          <h1 className="ms-display hidden text-[44px] lg:block">Course catalog</h1>
          <p className="text-[17px] tabular-nums text-ms-muted lg:mt-3" aria-live="polite">
            {summary}
          </p>
        </header>

        {!failed && courses && courses.length > 0 && (
          <div className="mb-5 flex flex-wrap gap-3">
            <input
              id="catalog-search"
              type="search"
              aria-label="Search courses"
              placeholder="Search by name, code or instructor"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={`${ms.input} !mt-0 sm:max-w-[400px]`}
            />
            <select
              aria-label="Subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              className={`${ms.input} !mt-0 cursor-pointer sm:max-w-[300px]`}
            >
              <option value="">{text ? 'All subjects' : 'Choose a subject'}</option>
              {subjects.map(([name, total]) => (
                <option key={name} value={name}>
                  {name} ({total})
                </option>
              ))}
            </select>
            {browsing && shown.length > 0 && (
              <button type="button" onClick={clear} className={ms.btnSecondary}>
                Clear
              </button>
            )}
          </div>
        )}

        {content}
      </div>

      {open && (
        <CatalogCourseDialog
          key={open._id}
          course={open}
          viewer={user}
          busy={busy}
          onClose={() => setOpenId(null)}
          onEnroll={() => void change('enroll', "You're enrolled in this course.", "That didn't work. Try enrolling again.")}
          onLeave={() => void change('unenroll-self', 'You left the course.', "That didn't work. Try leaving again.")}
          onLeaveWaitlist={() => void change('leave-waitlist', 'You left the waitlist.', "That didn't work. Try again.")}
        />
      )}
    </SwipeableContainer>
  );
};

export default Catalog;
