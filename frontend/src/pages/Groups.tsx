import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid, List } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useCourse } from '../contexts/CourseContext';
import { useUserPreferencesQuery } from '../hooks/useUserPreferencesQuery';
import { useBottomNavSwipe } from '../hooks/useBottomNavSwipe';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import MobileTopNav from '../components/common/MobileTopNav';
import SwipeableContainer from '../components/common/SwipeableContainer';
import { GroupTile } from '../components/groups/GroupTile';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

type Person = { firstName: string; lastName?: string };
type CourseRef = { _id: string; title: string } | null;

interface Group {
  _id: string;
  name: string;
  course: CourseRef;
  members?: Person[];
  leader?: Person | null;
}

interface GroupSet {
  _id: string;
  name: string;
  course: CourseRef;
  allowSelfSignup: boolean;
  totalGroups?: number;
  totalMembers?: number;
}

type Item = { id: string; to: string; name: string; course: CourseRef; details: string[] };
type Totals = { totalGroups: number; totalMembers: number };

const FALLBACK_COLOR = '#556B2F';
const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4';

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

const fromGroupSet = (set: GroupSet): Item => ({
  id: set._id,
  to: `/groupsets/${set._id}`,
  name: set.name,
  course: set.course,
  details: [
    `${count(set.totalGroups ?? 0, 'group')}, ${count(set.totalMembers ?? 0, 'student')}`,
    ...(set.allowSelfSignup ? ['Students can join themselves'] : []),
  ],
});

const fromGroup = (group: Group): Item => ({
  id: group._id,
  to: `/groups/${group._id}`,
  name: group.name,
  course: group.course,
  details: [
    count(group.members?.length ?? 0, 'member'),
    ...(group.leader ? [`Leader: ${[group.leader.firstName, group.leader.lastName].filter(Boolean).join(' ')}`] : []),
  ],
});

/** Teachers see the group sets in their courses; students see the groups they are in. */
const Groups: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { courses } = useCourse();
  const isTeacher = user?.role === 'teacher' || user?.role === 'admin';
  const { data: preferences } = useUserPreferencesQuery(Boolean(user?._id) && !isTeacher);
  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();

  const [items, setItems] = useState<Item[] | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState('all');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  const userId = user?._id;
  const load = useCallback(async () => {
    if (!userId) return;
    setFailed(false);
    try {
      const { data } = await api.get(isTeacher ? '/groups/sets/my' : '/groups/my');
      const rows = Array.isArray(data?.data) ? data.data : [];
      setItems(isTeacher ? rows.map(fromGroupSet) : rows.map(fromGroup));
      setTotals(data?.stats ?? null);
    } catch {
      setFailed(true);
    }
  }, [userId, isTeacher]);

  useEffect(() => {
    void load();
  }, [load]);

  const courseOptions = useMemo(() => {
    const options = new Map<string, { title: string; count: number }>();
    for (const { course } of items ?? []) {
      if (!course) continue;
      options.set(course._id, { title: course.title, count: (options.get(course._id)?.count ?? 0) + 1 });
    }
    return [...options].sort(([, a], [, b]) => a.title.localeCompare(b.title));
  }, [items]);

  // Students can pick their own colour for a course; teachers see the course's colour.
  const colorOf = (course: CourseRef) => {
    if (!course) return FALLBACK_COLOR;
    const own = isTeacher ? undefined : preferences?.courseColors?.[course._id];
    return own || courses.find((other) => other._id === course._id)?.defaultColor || FALLBACK_COLOR;
  };

  const text = search.trim().toLowerCase();
  const filtered = Boolean(text) || courseId !== 'all';
  const shown = (items ?? []).filter(
    (item) =>
      (courseId === 'all' || item.course?._id === courseId) &&
      (!text || [item.name, item.course?.title].some((value) => value?.toLowerCase().includes(text)))
  );

  const noun = isTeacher ? 'group set' : 'group';
  const title = isTeacher ? 'All group sets' : 'All groups';
  let summary = isTeacher ? 'Group sets from all your courses' : 'The groups you are in, from all your courses';
  if (items && filtered) {
    summary = `${shown.length} of ${count(items.length, noun)}`;
  } else if (items?.length && totals) {
    summary = `${count(items.length, noun)}, ${count(totals.totalGroups, 'group')} and ${count(totals.totalMembers, 'student')} across your courses`;
  }

  const notice = (heading: string, detail: string, action?: React.ReactNode, role?: 'alert') => (
    <div role={role} className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
      <h2 className={ms.h3}>{heading}</h2>
      <p className={`${ms.body} mt-1 max-w-[56ch]`}>{detail}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );

  let content: React.ReactNode;
  if (!authLoading && !user) {
    content = notice(
      'Sign in to see your groups',
      'Your groups appear here once you have signed in.',
      <Link to="/login" className={ms.btnPrimary}>
        Sign in
      </Link>
    );
  } else if (failed) {
    content = notice(
      "Your groups didn't load",
      'Check your connection, then try again.',
      <button type="button" onClick={() => void load()} className={ms.btnPrimary}>
        Try again
      </button>,
      'alert'
    );
  } else if (!items) {
    content = (
      <div role="status" aria-label="Loading groups" className={GRID}>
        {[1, 2, 3, 4].map((tile) => (
          <div key={tile} className="animate-pulse overflow-hidden rounded-lg border border-ms-line motion-reduce:animate-none">
            <div className="h-20 bg-ms-sunk" />
            <div className="space-y-2.5 p-4">
              <div className="h-5 w-2/3 rounded bg-ms-sunk" />
              <div className="h-4 w-1/2 rounded bg-ms-sunk" />
            </div>
          </div>
        ))}
      </div>
    );
  } else if (items.length === 0) {
    content = isTeacher
      ? notice(
          'No group sets yet',
          'Group sets are made inside a course. Open one of your courses and choose Groups to make the first one.',
          <Link to="/dashboard" className={ms.btnPrimary}>
            Go to my courses
          </Link>
        )
      : notice("You're not in any groups yet", 'When your teacher adds you to a group, it appears here.');
  } else if (shown.length === 0) {
    content = notice(
      `No ${noun}s match`,
      'Try another name or course.',
      <button
        type="button"
        onClick={() => {
          setSearch('');
          setCourseId('all');
        }}
        className={ms.btnSecondary}
      >
        Clear search
      </button>
    );
  } else {
    content = (
      <ul aria-label={title} className={layout === 'grid' ? GRID : `${ms.sheet} divide-y divide-ms-line`}>
        {shown.map((item) => (
          <GroupTile
            key={item.id}
            to={item.to}
            name={item.name}
            course={item.course?.title}
            color={colorOf(item.course)}
            details={item.details}
            layout={layout}
          />
        ))}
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
      <MobileTopNav title="Groups" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
      <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

      <div className="mx-auto w-full max-w-[1440px] px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <header className="mb-6">
          <h1 className="ms-display hidden text-[44px] lg:block">{title}</h1>
          <p className="text-[17px] tabular-nums text-ms-muted lg:mt-3" aria-live="polite">
            {summary}
          </p>
        </header>

        {!failed && items && items.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <input
              type="search"
              aria-label={`Search ${noun}s`}
              placeholder="Search by name or course"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={`${ms.input} !mt-0 sm:max-w-[320px]`}
            />
            {courseOptions.length > 1 && (
              <select
                aria-label="Course"
                value={courseId}
                onChange={(event) => setCourseId(event.target.value)}
                className={`${ms.input} !mt-0 !w-auto min-w-0 flex-1 cursor-pointer sm:max-w-[320px]`}
              >
                <option value="all">All courses</option>
                {courseOptions.map(([id, option]) => (
                  <option key={id} value={id}>
                    {option.title} ({option.count})
                  </option>
                ))}
              </select>
            )}
            <div role="group" aria-label="Layout" className="ml-auto flex gap-1">
              {([['grid', 'Grid', LayoutGrid], ['list', 'List', List]] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={layout === id}
                  aria-label={label}
                  title={label}
                  onClick={() => setLayout(id)}
                  className={`flex h-11 w-11 items-center justify-center rounded-md !p-0 transition-colors ${
                    layout === id ? 'bg-ms-sunk text-ms-ink' : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden />
                </button>
              ))}
            </div>
          </div>
        )}

        {content}
      </div>
    </SwipeableContainer>
  );
};

export default Groups;
