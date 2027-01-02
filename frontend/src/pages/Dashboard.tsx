import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useCourse } from '../contexts/CourseContext';
import { useAuth } from '../contexts/AuthContext';
import { ToDoPanel } from '../components/common/ToDoPanel';
import { prepareCoursePage } from '../lib/prefetch';
import { CourseCard, MAX_SHORTCUTS } from '../components/dashboard/CourseCard';
import { Bell, Plus, QrCode } from 'lucide-react';
import { updateUserPreferences } from '../services/api';
import {
  fetchCourseAveragesBatch,
  fetchStudentCourseGradesBatch,
  readDashboardGradesCache,
  writeDashboardGradesCache,
} from '../services/dashboardGradesService';
import NotificationCenter from '../components/common/NotificationCenter';
import MobileTopNav from '../components/common/MobileTopNav';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import { NavCustomizationModal, NavItem, ALL_NAV_OPTIONS, getDefaultNavItemIds } from '../components/layout/NavCustomizationModal';
import { CourseCardSkeleton } from '../components/common/SkeletonLoader';
import PullToRefresh from '../components/common/PullToRefresh';
import SwipeableContainer from '../components/common/SwipeableContainer';
import { useBottomNavSwipe } from '../hooks/useBottomNavSwipe';
import ScanCourseQrModal from '../components/course/ScanCourseQrModal';
import JoinCourseModal from '../components/course/JoinCourseModal';
import { extractJoinTokenFromQrText } from '../utils/joinCourseToken';
import { toast } from 'react-toastify';
import { useNotificationBadge } from '../hooks/notifications/useNotificationBadge';
import { useUserPreferencesQuery, userPreferencesQueryKey } from '../hooks/useUserPreferencesQuery';
import { useQueryClient } from '@tanstack/react-query';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';
import { useGridReorder, type ReorderHandleProps } from '../hooks/useGridReorder';
import { usePhoneDevice } from '../utils/adminPhoneAccess';

const PAGE = 'mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-10';
const COURSE_GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3';
const SECTION_TITLE = 'ms-display mb-4 text-[26px] text-ms-ink';

function SectionCount({ value }: { value: number }) {
  return <span className="ml-2 font-normal tabular-nums text-ms-muted">{value}</span>;
}

function DashboardSkeleton() {
  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page" aria-busy="true" aria-label="Loading courses">
      <div className={`${PAGE} pb-8 pt-[88px] lg:pt-10`}>
        <div className="mb-10 h-10 w-56 animate-pulse rounded-md bg-ms-sunk" />
        <div className={COURSE_GRID}>
          <CourseCardSkeleton count={6} />
        </div>
      </div>
    </div>
  );
}

export function Dashboard() {
  const courseContext = useCourse();
  const { user } = useAuth();
  const navigate = useNavigate();
  const isPhone = usePhoneDevice();
  const [searchParams, setSearchParams] = useSearchParams();
  
  // Safety check - ensure context is available
  if (!courseContext) {
    return <DashboardSkeleton />;
  }

  const { courses, loading, error, updateCourseDefaultColor, getCourses } = courseContext;
  const queryClient = useQueryClient();

  // Refresh function for pull-to-refresh
  const handleRefresh = async () => {
    await getCourses();
  };

  // Swipe navigation for bottom nav
  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();
  
  // User course color preferences (students only — sourced from React Query, not duplicated local state)
  const { data: userPreferences } = useUserPreferencesQuery(Boolean(user?._id));
  const userCourseColors = userPreferences?.courseColors ?? {};
  /** Course whose colour and shortcut menu is open. */
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  
  // State to track selected icons for each course (default to first 3)
  const [courseIcons, setCourseIcons] = useState<{ [key: string]: string[] }>(() => {
    // Load icons from localStorage on component mount
    const savedIcons = localStorage.getItem('courseIcons');
    return savedIcons ? JSON.parse(savedIcons) : {};
  });
  
  const [showNotificationCenter, setShowNotificationCenter] = useState(false);
  const { unreadCount: notificationCount } = useNotificationBadge();
  
  // Navigation customization state
  const [showNavCustomization, setShowNavCustomization] = useState(false);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);
  const [currentNavItems, setCurrentNavItems] = useState<NavItem[]>([]);
  const [showGrades, setShowGrades] = useState(() => {
    const saved = localStorage.getItem('showGrades');
    return saved ? JSON.parse(saved) : true;
  });
  const [courseGrades, setCourseGrades] = useState<{ [courseId: string]: { grade: number | null; letter?: string } }>({});
  const [loadingGrades, setLoadingGrades] = useState<{ [courseId: string]: boolean }>({});
  
  // Course order state for drag and drop (must be before early returns)
  const [courseOrder, setCourseOrder] = useState<string[]>(() => {
    const saved = localStorage.getItem('courseOrder');
    return saved ? JSON.parse(saved) : [];
  });
  const [showCourseQrScanner, setShowCourseQrScanner] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinCredential, setJoinCredential] = useState('');

  const isTeacherOrAdmin = user?.role === 'teacher' || user?.role === 'admin';

  const getCourseGrade = (courseId: string) => {
    if (!showGrades) return undefined;
    const entry = courseGrades[courseId];
    return {
      label: isTeacherOrAdmin ? 'Class average' : 'Your grade',
      loading: loadingGrades[courseId] || !entry,
      value: entry?.grade ?? null,
      letter: isTeacherOrAdmin ? undefined : entry?.letter,
    };
  };

  const handleCourseQrScanSuccess = useCallback(
    (text: string) => {
      const token = extractJoinTokenFromQrText(text);
      setShowCourseQrScanner(false);
      if (token) {
        setJoinCredential(token);
        setShowJoinModal(true);
      } else {
        toast.error('Could not read a course join code from that QR.');
      }
    },
    []
  );

  useEffect(() => {
    if (searchParams.get('join') !== '1') return;
    setJoinCredential(searchParams.get('t') || searchParams.get('c') || '');
    setShowJoinModal(true);
  }, [searchParams]);

  const closeJoinModal = useCallback(() => {
    setShowJoinModal(false);
    setJoinCredential('');
    if (searchParams.get('join') || searchParams.get('t') || searchParams.get('c')) {
      const next = new URLSearchParams(searchParams);
      next.delete('join');
      next.delete('t');
      next.delete('c');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const joinModal = (
    <JoinCourseModal
      isOpen={showJoinModal}
      initialCredential={joinCredential}
      onClose={closeJoinModal}
    />
  );

  useEffect(() => prepareCoursePage(), []);

  // Load user preferences on mount and when user changes
  useEffect(() => {
    if (!user) {
      setOpenMenu(null);
    }
  }, [user?._id]);

  // Fetch course grades when showGrades is enabled
  useEffect(() => {
    if (!showGrades) {
      setCourseGrades({});
      setLoadingGrades({});
      return;
    }

    if (!courses || courses.length === 0) return;
    if (!user?._id) return;

    let cancelled = false;
    const publishedCoursesList = courses.filter((course) => course.published);
    if (publishedCoursesList.length === 0) return;

    const courseIds = publishedCoursesList.map((c) => String(c._id));
    const userId = String(user._id);
    const cachedGrades = readDashboardGradesCache(userId);

    const hydrated: typeof courseGrades = {};
    courseIds.forEach((id) => {
      if (Object.prototype.hasOwnProperty.call(cachedGrades, id)) {
        hydrated[id] = cachedGrades[id];
      }
    });

    if (Object.keys(hydrated).length > 0) {
      setCourseGrades((prev) => ({ ...hydrated, ...prev }));
    }

    setLoadingGrades(() => {
      const next: Record<string, boolean> = {};
      courseIds.forEach((id) => {
        next[id] = !Object.prototype.hasOwnProperty.call(hydrated, id);
      });
      return next;
    });

    const applyGrades = (grades: typeof courseGrades) => {
      if (cancelled) return;
      setCourseGrades((prev) => {
        const merged = { ...prev, ...grades };
        writeDashboardGradesCache(userId, merged);
        return merged;
      });
      setLoadingGrades((prev) => {
        const next = { ...prev };
        courseIds.forEach((courseId) => {
          next[courseId] = false;
        });
        return next;
      });
    };

    const fetchTeacherAveragesBatch = async () => {
      try {
        const grades = await fetchCourseAveragesBatch(courseIds);
        applyGrades(grades);
      } catch {
        if (!cancelled) {
          const fallback: typeof courseGrades = {};
          courseIds.forEach((courseId) => {
            fallback[courseId] = hydrated[courseId] ?? { grade: null };
          });
          applyGrades(fallback);
        }
      }
    };

    if (isTeacherOrAdmin) {
      void fetchTeacherAveragesBatch();
      return () => {
        cancelled = true;
      };
    }

    const fetchStudentGradesBatch = async () => {
      try {
        const grades = await fetchStudentCourseGradesBatch(courseIds);
        applyGrades(grades);
      } catch {
        if (!cancelled) {
          const fallback: typeof courseGrades = {};
          courseIds.forEach((courseId) => {
            fallback[courseId] = hydrated[courseId] ?? { grade: null };
          });
          applyGrades(fallback);
        }
      }
    };

    void fetchStudentGradesBatch();

    return () => {
      cancelled = true;
    };
  }, [showGrades, courses, isTeacherOrAdmin, user?._id]);

  // Load current navigation items
  useEffect(() => {
    const loadNavItems = () => {
      try {
        const saved = localStorage.getItem('bottomNavItems');
        if (saved) {
          const savedItems = JSON.parse(saved);
          const mappedItems = savedItems.map((item: any) => {
            const option = ALL_NAV_OPTIONS.find(opt => opt.id === item.id);
            if (option) {
              return {
                ...option,
                ...item
              };
            }
            return null;
          }).filter((item: NavItem | null): item is NavItem => item !== null);
          
          // Filter out 'my-course' if user is not a teacher or admin
          const filteredItems = mappedItems.filter((item: NavItem) => {
            if (item.id === 'my-course' && user?.role !== 'teacher' && user?.role !== 'admin') {
              return false;
            }
            return true;
          });
          
          if (filteredItems.length > 0) {
            setCurrentNavItems(filteredItems);
            return;
          }
        }
      } catch (error) {
        }
      
      // Default items
      const availableOptions = ALL_NAV_OPTIONS.filter(option => {
        if (option.id === 'my-course') {
          return user?.role === 'teacher' || user?.role === 'admin';
        }
        return true;
      });
      
      const defaultItems = getDefaultNavItemIds(user?.role)
        .map(id => availableOptions.find(opt => opt.id === id))
        .filter((item): item is NavItem => item !== undefined);
      setCurrentNavItems(defaultItems);
    };

    loadNavItems();
  }, [user?.role]);

  useEffect(() => {
    if (!openMenu) return undefined;
    const closeOnOutsidePress = (event: MouseEvent) => {
      if (!(event.target as Element).closest('[data-course-menu]')) setOpenMenu(null);
    };
    document.addEventListener('mousedown', closeOnOutsidePress);
    return () => document.removeEventListener('mousedown', closeOnOutsidePress);
  }, [openMenu]);

  // Split courses into published and unpublished, then apply custom order
  // Must be computed before early returns to avoid hooks violation
  // Apply custom order to published courses
  const { publishedCourses, unpublishedCourses } = React.useMemo(() => {
    const publishedCoursesRaw = (courses || []).filter(course => course.published);
    const unpublishedCoursesList = (courses || []).filter(course => !course.published);
    
    // Apply custom order to published courses
    if (courseOrder.length === 0 || publishedCoursesRaw.length === 0) {
      return { publishedCourses: publishedCoursesRaw, unpublishedCourses: unpublishedCoursesList };
    }
    
    // Create a map for quick lookup
    const courseMap = new Map(publishedCoursesRaw.map(c => [c._id, c]));
    // Order by saved order, then append any new courses
    const ordered: typeof publishedCoursesRaw = [];
    const used = new Set<string>();
    
    for (const id of courseOrder) {
      if (courseMap.has(id)) {
        ordered.push(courseMap.get(id)!);
        used.add(id);
      }
    }
    
    // Add any courses not in the saved order
    for (const course of publishedCoursesRaw) {
      if (!used.has(course._id)) {
        ordered.push(course);
      }
    }
    
    return { publishedCourses: ordered, unpublishedCourses: unpublishedCoursesList };
  }, [courses, courseOrder]);

  const reorder = useGridReorder(
    publishedCourses.map((course) => course._id),
    (ids) => {
      setCourseOrder(ids);
      localStorage.setItem('courseOrder', JSON.stringify(ids));
    }
  );

  if (loading) {
    return (
      <>
        <DashboardSkeleton />
        {joinModal}
      </>
    );
  }

  if (error) {
    return (
      <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page">
        <div className={`${PAGE} pt-20 lg:pt-10`} role="alert">
          <h1 className={ms.h3}>Your courses didn't load</h1>
          <p className={`${ms.body} mt-1`}>{error}</p>
          <button type="button" onClick={() => void getCourses()} className={`${ms.btnPrimary} mt-5`}>
            Try again
          </button>
        </div>
        {joinModal}
      </div>
    );
  }

  const handleCardClick = (courseId: string) => {
    navigate(`/courses/${courseId}`);
  };

  const handleColorChange = async (courseId: string, color: string) => {
    try {
      if (isTeacherOrAdmin) {
        await updateCourseDefaultColor(courseId, color);
      } else {
        const newColors = {
          ...userCourseColors,
          [courseId]: color,
        };

        queryClient.setQueryData(userPreferencesQueryKey, (old: Record<string, unknown> | undefined) => ({
          ...(old ?? {}),
          courseColors: newColors,
        }));

        const response = await updateUserPreferences({ courseColors: newColors });
        const savedColors = response.data?.preferences?.courseColors;
        if (savedColors) {
          queryClient.setQueryData(userPreferencesQueryKey, (old: Record<string, unknown> | undefined) => ({
            ...(old ?? {}),
            ...response.data.preferences,
            courseColors: savedColors,
          }));
        }
      }
      setOpenMenu(null);
    } catch (err) {
      if (!isTeacherOrAdmin) {
        await queryClient.invalidateQueries({ queryKey: userPreferencesQueryKey });
      }
      toast.error('Failed to update course color');
    }
  };

  const getCourseColor = (courseId: string) => {
    const course = courses.find(c => c._id === courseId);
    
    if (isTeacherOrAdmin) {
      // Teachers see the course's defaultColor
      return course?.defaultColor || '#556B2F';
    } else {
      // Students: priority is user's personal color > course defaultColor > fallback
      if (userCourseColors[courseId]) {
        return userCourseColors[courseId];
      }
      return course?.defaultColor || '#556B2F';
    }
  };

  const getCourseIcons = (courseId: string) => {
    return courseIcons[courseId] || ['announcements', 'pages', 'discussions']; // Default icons
  };

  const handleIconToggle = (courseId: string, iconId: string) => {
    const currentIcons = getCourseIcons(courseId);
    const isSelected = currentIcons.includes(iconId);
    
    let newIcons;
    if (isSelected) {
      // Remove icon
      newIcons = currentIcons.filter(id => id !== iconId);
    } else {
      // Add icon
      if (currentIcons.length < MAX_SHORTCUTS) {
        newIcons = [...currentIcons, iconId];
      } else {
        return; // Don't update if already at max
      }
    }
    
    const newCourseIcons = {
      ...courseIcons,
      [courseId]: newIcons
    };
    setCourseIcons(newCourseIcons);
    // Save to localStorage
    localStorage.setItem('courseIcons', JSON.stringify(newCourseIcons));
  };

  const renderCourseCard = (
    course: (typeof publishedCourses)[number],
    reorderHandleProps?: ReorderHandleProps
  ) => (
    <CourseCard
      courseId={course._id}
      title={course.title}
      code={course.catalog?.courseCode}
      instructor={
        course.instructor ? `${course.instructor.firstName} ${course.instructor.lastName}` : undefined
      }
      color={getCourseColor(course._id)}
      grade={course.published ? getCourseGrade(course._id) : undefined}
      shortcutIds={getCourseIcons(course._id)}
      menuOpen={openMenu === course._id}
      dragging={reorder.draggingId === course._id}
      reorderHandleProps={reorderHandleProps}
      onOpen={() => handleCardClick(course._id)}
      onOpenSection={(section) => navigate(`/courses/${course._id}/${section}`)}
      onMenuToggle={(open) => setOpenMenu(open ? course._id : null)}
      onColorChange={(color) => void handleColorChange(course._id, color)}
      onShortcutToggle={(id) => handleIconToggle(course._id, id)}
    />
  );

  const joinActions = (
    <>
      <button type="button" onClick={() => setShowCourseQrScanner(true)} className={`${ms.btnPrimary} gap-2`}>
        <QrCode className="h-[18px] w-[18px] shrink-0" aria-hidden />
        Join with QR
      </button>
      <button
        type="button"
        onClick={() => {
          setJoinCredential('');
          setShowJoinModal(true);
        }}
        className={ms.btnSecondary}
      >
        Enter join code
      </button>
    </>
  );

  return (
    <div className="ms-theme ms-app ms-app-page flex min-h-full flex-1 flex-col bg-ms-page text-ms-ink">
      <MobileTopNav
        title="Dashboard"
        leftAction="user"
        onLeftActionClick={() => setShowBurgerMenu(true)}
      />
      <BurgerMenu
        showBurgerMenu={showBurgerMenu}
        setShowBurgerMenu={setShowBurgerMenu}
        showNavCustomization={showNavCustomization}
        setShowNavCustomization={setShowNavCustomization}
        showGrades={showGrades}
        setShowGrades={setShowGrades}
        currentNavItems={currentNavItems}
        setCurrentNavItems={setCurrentNavItems}
      />

      <SwipeableContainer
        onSwipeLeft={swipeEnabled ? handleSwipeLeft : undefined}
        onSwipeRight={swipeEnabled ? handleSwipeRight : undefined}
        enabled={swipeEnabled}
        preventScrollInterference={true}
        className="min-h-full flex-1"
      >
        <PullToRefresh onRefresh={handleRefresh} className="min-h-full">
          <div className={`${PAGE} pb-8 pt-[88px] lg:pt-10`}>
            <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between lg:mb-10">
              <div className="min-w-0">
                <h1 className="ms-display hidden text-[44px] lg:block">Dashboard</h1>
                <p className="text-[17px] text-ms-muted lg:mt-2">Welcome back, {user?.firstName}</p>
              </div>
              <div className="flex items-center gap-2.5 [&>a]:flex-1 [&>button]:flex-1 sm:[&>a]:flex-none sm:[&>button]:flex-none">
                {isTeacherOrAdmin && !isPhone ? (
                  <Link to="/courses/create" className={`${ms.btnPrimary} gap-2`}>
                    <Plus className="h-[18px] w-[18px] shrink-0" aria-hidden />
                    Create course
                  </Link>
                ) : user?.role === 'student' && publishedCourses.length > 0 ? (
                  joinActions
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowNotificationCenter(!showNotificationCenter)}
                  className="relative hidden h-[42px] w-[42px] items-center justify-center rounded-md border border-ms-line transition-colors hover:bg-ms-sunk lg:flex"
                  aria-label={
                    notificationCount > 0 ? `Notifications, ${notificationCount} unread` : 'Notifications'
                  }
                >
                  <Bell className="h-5 w-5" aria-hidden />
                  {notificationCount > 0 && (
                    <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-md bg-red-600 px-1 text-[13px] font-semibold leading-none text-white">
                      {notificationCount > 9 ? '9+' : notificationCount}
                    </span>
                  )}
                </button>
              </div>
            </header>

            {/* Outside the header so its fixed positioning is relative to the page */}
            <NotificationCenter
              isOpen={showNotificationCenter}
              onClose={() => setShowNotificationCenter(false)}
            />

            <div className="flex flex-col gap-10 lg:flex-row lg:gap-12">
              <div className="min-w-0 flex-1">
                <section aria-labelledby="dashboard-courses">
                  <h2 id="dashboard-courses" className={SECTION_TITLE}>
                    {isTeacherOrAdmin ? 'Published courses' : 'My courses'}
                    {publishedCourses.length > 0 && <SectionCount value={publishedCourses.length} />}
                  </h2>
                  {publishedCourses.length === 0 ? (
                    <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
                      <h3 className={ms.h3}>
                        {isTeacherOrAdmin ? 'No published courses yet' : 'You are not in any courses yet'}
                      </h3>
                      <p className={`${ms.body} mt-1 max-w-[52ch]`}>
                        {isTeacherOrAdmin
                          ? 'Create a course, or publish one you have already started, and it will show here.'
                          : 'Join with the code or QR from your teacher, or look for a course in the catalog.'}
                      </p>
                      {!isTeacherOrAdmin && (
                        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                          {joinActions}
                          <Link to="/catalog" className={ms.btnSecondary}>
                            Browse catalog
                          </Link>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div ref={reorder.gridRef} className={COURSE_GRID}>
                        {publishedCourses.map((course) => (
                          <div key={course._id}>
                            {renderCourseCard(
                              course,
                              publishedCourses.length > 1 ? reorder.handleProps(course._id) : undefined
                            )}
                          </div>
                        ))}
                      </div>
                      <p className="sr-only" aria-live="polite">
                        {reorder.announcement}
                      </p>
                    </>
                  )}
                </section>

                {isTeacherOrAdmin && (
                  <section aria-labelledby="dashboard-unpublished" className="mt-12">
                    <h2 id="dashboard-unpublished" className={SECTION_TITLE}>
                      Unpublished courses
                      {unpublishedCourses.length > 0 && <SectionCount value={unpublishedCourses.length} />}
                    </h2>
                    {unpublishedCourses.length === 0 ? (
                      <p className={ms.body}>Courses you are still preparing show here. Students can't see them.</p>
                    ) : (
                      <div className={COURSE_GRID}>
                        {unpublishedCourses.map((course) => (
                          <div key={course._id}>{renderCourseCard(course)}</div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </div>

              {/* On phones this is its own tab. Hidden while notifications cover the same corner. */}
              <aside
                className={`hidden w-[340px] shrink-0 lg:block xl:w-[380px] ${
                  showNotificationCenter ? 'invisible' : 'visible'
                }`}
              >
                <ToDoPanel />
              </aside>
            </div>
          </div>
        </PullToRefresh>
      </SwipeableContainer>

      <ScanCourseQrModal
        isOpen={showCourseQrScanner}
        onClose={() => setShowCourseQrScanner(false)}
        onScanSuccess={handleCourseQrScanSuccess}
      />

      {joinModal}

      <NavCustomizationModal
        isOpen={showNavCustomization}
        onClose={() => {
          setShowNavCustomization(false);
          setShowBurgerMenu(false);
        }}
        onSave={(items) => {
          setCurrentNavItems(items);
        }}
        currentItems={currentNavItems}
      />
    </div>
  );
}
