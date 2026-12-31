import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { 
  User, 
  Gauge, 
  BookOpen, 
  Calendar, 
  Inbox, 
  Users, 
  LogOut,
  Settings,
  Shield,
  Database,
  Search,
  FileText,
  Clock,
  ClipboardList,
  MessageSquare,
  HelpCircle,
  GraduationCap,
  ClipboardCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCourse } from '../../contexts/CourseContext';
import { useOptionalTenant } from '../../contexts/TenantContext';
import { useUnreadMessages } from '../../hooks/useUnreadMessages';
import { useCollegeAcademics } from '../../hooks/useCollegeAcademics';
import { getImageUrl } from '../../services/api';
import { NavCountBadge } from '../common/NavCountBadge';
import { WaitingBadge } from '../../pages/help/WaitingCount';
import { isHelpPath, PLATFORM_HOME } from '../../utils/loginRedirect';
import { performLogout } from '../../utils/authLogout';
import '../../styles/msTheme.css';

const HELP = { label: 'Help', icon: HelpCircle, to: '/help' };

const getNavItems = (userRole: string, college: boolean, institutionMode?: string) => {
  // Platform boss — tenants only, not school LMS / registrar
  if (userRole === 'platform_admin') {
    return [
      { label: 'Account', icon: User, to: '/account' },
      { label: 'Home', icon: Gauge, to: PLATFORM_HOME },
      { label: 'Institutions', icon: Database, to: '/admin/institutions' },
      { label: 'Help desk', icon: HelpCircle, to: '/help/desk' },
    ];
  }

  // Groups sits beside Courses for the roles that have it.
  const hasGroups = !['admin', 'registrar', 'department_admin'].includes(userRole);
  const baseItems = [
    { label: 'Account', icon: User, to: '/account' },
    { label: 'Dashboard', icon: Gauge, to: '/dashboard' },
    { label: 'Courses', icon: BookOpen, to: '/courses' },
    ...(hasGroups ? [{ label: 'Groups', icon: Users, to: '/groups' }] : []),
    { label: 'Calendar', icon: Calendar, to: '/calendar' },
    { label: 'Inbox', icon: Inbox, to: '/inbox' },
  ];

  // Registrar office — distinct from teaching LMS shell
  if (userRole === 'registrar' || userRole === 'department_admin') {
    return [
      { label: 'Account', icon: User, to: '/account' },
      { label: 'Office', icon: FileText, to: '/registrar' },
      { label: 'Inbox', icon: Inbox, to: '/inbox' },
      HELP,
    ];
  }

  // Add admin-specific items
  if (userRole === 'admin') {
    return [
      ...baseItems,
      { label: 'Users', icon: Users, to: '/admin/users' },
      { label: 'Office', icon: FileText, to: '/registrar' },
      { label: 'Settings', icon: Settings, to: '/admin/settings' },
      { label: 'Security', icon: Shield, to: '/admin/security' },
      HELP,
    ];
  }

  // Teacher dock — keep the day-to-day tools; register/campus live in courses or Office.
  if (userRole === 'teacher') {
    return [
      ...baseItems,
      { label: 'Timetable', icon: Clock, to: '/my-timetable' },
      ...(college ? [{ label: 'Exam marks', icon: ClipboardCheck, to: '/college-marks' }] : []),
      // Class exam mark sheets. Colleges mark by semester instead.
      ...(institutionMode === 'college' ? [] : [{ label: 'Marks', icon: ClipboardList, to: '/exam-marks' }]),
      { label: 'Welfare', icon: Shield, to: '/welfare' },
      { label: 'Parents', icon: MessageSquare, to: '/parent-messages' },
      { label: 'Catalog', icon: Search, to: '/catalog' },
      HELP,
    ];
  }

  // Add Catalog and Reports for students
  const studentItems = userRole === 'student' 
    ? [
        { label: 'Timetable', icon: Clock, to: '/my-timetable' },
        // Class exams and report cards. Colleges give results by semester instead.
        ...(institutionMode === 'college' ? [] : [{ label: 'Report card', icon: ClipboardList, to: '/my-report-card' }]),
        ...(college ? [{ label: 'My semester', icon: GraduationCap, to: '/my-college' }] : []),
      ]
    : [];
  return [...baseItems, { label: 'Catalog', icon: Search, to: '/catalog' }, ...studentItems, HELP];
};

/** Tile in the bottom dock. The focus ring is inset because the dock clips its edges. */
const sidebarNavBase =
  'group relative flex min-w-[4.5rem] shrink-0 flex-col items-center justify-center gap-1 rounded-md px-2.5 py-2 transition-colors focus-visible:![outline-offset:-2px]';

const sidebarNavInactive = 'text-white/75 hover:bg-white/[0.08] hover:text-white';

const sidebarNavActive = 'bg-white/[0.12] text-white';

const sidebarNavLabel = 'whitespace-nowrap text-[13px] font-medium leading-none';

/** How close the cursor must get to the viewport bottom before a tucked dock slides back up. */
const DOCK_REVEAL_ZONE_PX = 56;

/** Sliver of the dock left on screen while tucked, so it stays discoverable. */
const DOCK_PEEK_PX = 8;

function SidebarActiveRail({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="pointer-events-none absolute inset-x-3 top-0 h-[3px] rounded-b-sm bg-ms-gilt" aria-hidden />;
}

export default function GlobalSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { courses } = useCourse();
  const tenant = useOptionalTenant()?.tenant;
  const { unreadCount } = useUnreadMessages();
  const college = useCollegeAcademics() === true;
  const [showCourseDropdown, setShowCourseDropdown] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [courseDropdownPos, setCourseDropdownPos] = useState({ top: 0, left: 0 });
  const [pointerNearBottom, setPointerNearBottom] = useState(false);
  const [pointerOnDock, setPointerOnDock] = useState(false);
  const [dockFocused, setDockFocused] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const coursesButtonRef = useRef<HTMLButtonElement>(null);
  const dropdownPanelRef = useRef<HTMLDivElement>(null);
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateCourseDropdownPos = useCallback(() => {
    const button = coursesButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const panelWidth = 240 * (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1); // w-60
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - panelWidth / 2),
      window.innerWidth - panelWidth - 8
    );
    setCourseDropdownPos({ top: rect.top - 8, left });
  }, []);

  const prefersFinePointer =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /** The dock tucks away until the pointer nears it. Touch screens can't hover, so there the dashboard keeps it open. */
  const dockPinned =
    !prefersFinePointer && (location.pathname === '/dashboard' || location.pathname === '/');
  const dockRevealed =
    dockPinned || pointerNearBottom || pointerOnDock || dockFocused || showCourseDropdown;

  useEffect(() => {
    const handlePointerMove = (event: MouseEvent) => {
      const nearBottom = event.clientY >= window.innerHeight - DOCK_REVEAL_ZONE_PX;
      setPointerNearBottom((prev) => (prev === nearBottom ? prev : nearBottom));
    };
    // Moving down onto the taskbar leaves the window without another mousemove.
    const handlePointerLeave = () => setPointerNearBottom(false);
    window.addEventListener('mousemove', handlePointerMove);
    document.documentElement.addEventListener('mouseleave', handlePointerLeave);
    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      document.documentElement.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, []);

  // Leaving a page while the dock is peeking would otherwise strand it open.
  useEffect(() => {
    setPointerOnDock(false);
    setDockFocused(false);
  }, [location.pathname]);

  // Close dropdown when clicking/tapping outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      const insideTrigger = dropdownRef.current?.contains(target);
      const insidePanel = dropdownPanelRef.current?.contains(target);
      if (!insideTrigger && !insidePanel) {
        setShowCourseDropdown(false);
        if (hideTimeoutRef.current) {
          clearTimeout(hideTimeoutRef.current);
          hideTimeoutRef.current = null;
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!showCourseDropdown) return undefined;
    updateCourseDropdownPos();
    window.addEventListener('resize', updateCourseDropdownPos);
    window.addEventListener('scroll', updateCourseDropdownPos, true);
    return () => {
      window.removeEventListener('resize', updateCourseDropdownPos);
      window.removeEventListener('scroll', updateCourseDropdownPos, true);
    };
  }, [showCourseDropdown, updateCourseDropdownPos]);

  // Handle mouse enter - show dropdown and clear any pending hide
  const handleMouseEnter = () => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    updateCourseDropdownPos();
    setShowCourseDropdown(true);
  };

  // Handle mouse leave - delay hiding to allow time to move to dropdown
  const handleMouseLeave = () => {
    hideTimeoutRef.current = setTimeout(() => {
      setShowCourseDropdown(false);
      hideTimeoutRef.current = null;
    }, 300); // 300ms delay before hiding
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await performLogout(logout, navigate);
    } catch {
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const availableCourses = courses.filter((course) => course.published);

  const defaultLogoSrc = `${import.meta.env.BASE_URL}assets/Vedanta_logo.png`;
  const brandLogoSrc = tenant?.brand?.logoUrl
    ? getImageUrl(tenant.brand.logoUrl, { width: 96 })
    : defaultLogoSrc;

  const courseDropdownPanel =
    showCourseDropdown ? (
      <div
        ref={dropdownPanelRef}
        className="ms-theme ms-app fixed z-[100] max-h-[70vh] w-60 -translate-y-full overflow-y-auto rounded-lg border border-ms-line bg-ms-page py-1.5 text-ms-ink shadow-lg"
        style={{ top: courseDropdownPos.top, left: courseDropdownPos.left }}
        onMouseEnter={prefersFinePointer ? handleMouseEnter : undefined}
        onMouseLeave={prefersFinePointer ? handleMouseLeave : undefined}
      >
        {(!user || user.role !== 'teacher') && (
          <div className="px-4 pb-1 pt-2">
            <span className="text-[14px] text-ms-muted">Your courses</span>
          </div>
        )}
        {availableCourses.length > 0 ? availableCourses.map((course) => {
          const isCurrentCourse = location.pathname.startsWith(`/courses/${course._id}`);
          const courseCode = course.catalog?.courseCode || course.title;
          return (
            <Link
              key={course._id}
              to={`/courses/${course._id}`}
              onClick={() => {
                setShowCourseDropdown(false);
              }}
              className={`flex min-h-[44px] items-center px-4 py-2 text-[16px] transition-colors hover:bg-ms-sunk focus-visible:![outline-offset:-2px] ${
                isCurrentCourse ? 'bg-ms-sunk font-semibold text-ms-accent' : ''
              }`}
              title={course.title}
            >
              <span className="truncate">{courseCode}</span>
            </Link>
          );
        }) : user?.role === 'teacher' ? null : (
          <div className="px-4 py-2 text-[15px] text-ms-muted">No courses yet</div>
        )}
        {user?.role === 'teacher' && (
          <>
            {availableCourses.length > 0 && (
              <div className="my-1.5 border-t border-ms-line"></div>
            )}
            <Link
              to="/teacher/courses"
              onClick={() => {
                setShowCourseDropdown(false);
              }}
              className={`flex min-h-[44px] items-center px-4 py-2 text-[16px] font-medium transition-colors hover:bg-ms-sunk focus-visible:![outline-offset:-2px] ${
                location.pathname === '/teacher/courses' ? 'bg-ms-sunk font-semibold text-ms-accent' : ''
              }`}
            >
              <span>All my courses</span>
            </Link>
          </>
        )}
      </div>
    ) : null;


  return (
    <>
      {/* Desktop global nav — floating island at the bottom (mobile uses BottomNav) */}
      <nav 
        className="ms-theme ms-app ms-field fixed bottom-4 left-1/2 z-[60] hidden max-w-[calc(100vw-2rem)] flex-row items-center gap-1 overflow-hidden rounded-xl bg-ms-accent-hover px-2 py-1.5 shadow-lg transition-transform duration-300 ease-out motion-reduce:transition-none dark:border dark:border-ms-line dark:bg-ms-sunk lg:flex print:hidden"
        style={{
          transform: `translate(-50%, ${
            dockRevealed ? '0px' : `calc(100% + 1rem - ${DOCK_PEEK_PX}px)`
          })`,
        }}
        onMouseEnter={() => setPointerOnDock(true)}
        onMouseLeave={() => setPointerOnDock(false)}
        onFocusCapture={(event) => setDockFocused(event.target.matches(':focus-visible'))}
        onBlurCapture={() => setDockFocused(false)}
        data-testid="global-sidebar"
        aria-label="Global navigation"
      >
      <div className="flex shrink-0 items-center justify-center px-2">
        <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-md bg-white">
          <img
            src={brandLogoSrc}
            alt={tenant?.brand?.displayName || tenant?.name || 'MYSL8TE'}
            className="h-7 w-7 object-contain object-center"
            onError={(e) => {
              e.currentTarget.src = defaultLogoSrc;
            }}
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-row items-center gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {getNavItems(user?.role || '', college, tenant?.institutionMode).map(({ label, icon: Icon, to }) => {
          // Highlight 'Courses' for any /courses* route (but not /teacher/courses or /admin/courses)
          const isActive =
            (label === 'Courses' && (location.pathname.startsWith('/courses') || location.pathname === '/teacher/courses') && !location.pathname.startsWith('/admin/courses')) ||
            (label === 'Office' && location.pathname.startsWith('/registrar')) ||
            (['Help', 'Help desk'].includes(label) && isHelpPath(location.pathname)) ||
            (label === 'Institutions' && location.pathname.startsWith('/admin/institutions/')) ||
            (label === 'Account' && (location.pathname === '/account' || location.pathname === '/reports/transcript' || location.pathname === '/my-library')) ||
            (location.pathname === to && label !== 'Courses' && label !== 'Office' && label !== 'Account');
          
          // Dashboard home
          if (label === 'Dashboard') {
            const dashActive =
              location.pathname === '/dashboard' || location.pathname === '/';
            return (
              <Link
                key={label}
                to="/dashboard"
                className={`${sidebarNavBase} ${dashActive ? sidebarNavActive : sidebarNavInactive}`}
              >
                <SidebarActiveRail show={dashActive} />
                <Icon className="h-5 w-5" aria-hidden />
                <span className={sidebarNavLabel}>
                  {label}
                </span>
              </Link>
            );
          }

          // Special handling for Account item to show profile picture
          if (label === 'Account') {
            return (
              <Link
                key={label}
                to={to}
                className={`${sidebarNavBase} ${isActive ? sidebarNavActive : sidebarNavInactive}`}
              >
                <SidebarActiveRail show={isActive} />
                <div className="relative -my-0.5 flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-white/20">
                  {/* Fallback initials - always present as background */}
                  <span className="text-[11px] font-semibold text-white absolute inset-0 flex items-center justify-center">
                    {user?.firstName?.charAt(0) || ''}{user?.lastName?.charAt(0) || 'U'}
                  </span>
                  {/* Profile picture - overlays fallback when loaded */}
                  {user?.profilePicture && (
                    <img 
                      src={getImageUrl(user.profilePicture, { width: 80 })} 
                      alt={`${user.firstName} ${user.lastName}`}
                      className="w-full h-full object-cover rounded-full relative z-10"
                      onError={(e) => {
                        // Hide image on error - fallback will show through
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                </div>
                <span className={sidebarNavLabel}>
                  {label}
                </span>
              </Link>
            );
          }
          
          // Special handling for Courses with dropdown (skip hover for admins)
          if (label === 'Courses') {
            // Admins: Simple link to Course Oversight page
            if (user?.role === 'admin') {
              const isAdminCoursesActive = location.pathname === '/admin/courses';
              return (
                <Link
                  key={label}
                  to="/admin/courses"
                  className={`${sidebarNavBase} ${isAdminCoursesActive ? sidebarNavActive : sidebarNavInactive}`}
                >
                  <SidebarActiveRail show={isAdminCoursesActive} />
                  <BookOpen className="h-5 w-5" aria-hidden />
                  <span className={sidebarNavLabel}>
                    {label}
                  </span>
                </Link>
              );
            }
            
            // Non-admin users: Dropdown with hover
            return (
              <div 
                key={label} 
                className="relative shrink-0" 
                ref={dropdownRef}
                onMouseEnter={prefersFinePointer ? handleMouseEnter : undefined}
                onMouseLeave={prefersFinePointer ? handleMouseLeave : undefined}
              >
                <button
                  ref={coursesButtonRef}
                  type="button"
                  onClick={() => {
                    if (hideTimeoutRef.current) {
                      clearTimeout(hideTimeoutRef.current);
                      hideTimeoutRef.current = null;
                    }
                    const next = !showCourseDropdown;
                    if (next) updateCourseDropdownPos();
                    setShowCourseDropdown(next);
                  }}
                  aria-expanded={showCourseDropdown}
                  aria-haspopup="true"
                  className={`${sidebarNavBase} ${isActive ? sidebarNavActive : sidebarNavInactive}`}
                >
                  <SidebarActiveRail show={isActive} />
                  <BookOpen className="h-5 w-5" aria-hidden />
                  <span className={sidebarNavLabel}>
                    {label}
                  </span>
                </button>
              </div>
            );
          }
          
          // Special handling for Inbox with unread indicator
          if (label === 'Inbox') {
            return (
              <Link
                key={label}
                to={to}
                className={`${sidebarNavBase} ${isActive ? sidebarNavActive : sidebarNavInactive}`}
                aria-label={
                  unreadCount > 0 ? `${label}, ${unreadCount} unread` : label
                }
              >
                <SidebarActiveRail show={isActive} />
                <div className="relative inline-flex">
                  <Icon className="h-5 w-5" aria-hidden />
                  <NavCountBadge count={unreadCount} variant="sidebar" />
                </div>
                <span className={sidebarNavLabel}>
                  {label}
                </span>
              </Link>
            );
          }
          
          return (
            <Link
              key={label}
              to={to}
              className={`${sidebarNavBase} ${isActive ? sidebarNavActive : sidebarNavInactive}`}
            >
              <SidebarActiveRail show={isActive} />
              <Icon className="h-5 w-5" aria-hidden />
              <span className={sidebarNavLabel}>
                {label}
              </span>
              {label === 'Help' && (
                <span className="absolute left-1/2 top-2 ml-2.5">
                  <WaitingBadge variant="sidebar" />
                </span>
              )}
            </Link>
          );
        })}
      </div>
      
      {/* Logout — trailing edge of dock */}
      <div className="ml-1 shrink-0 border-l border-white/15 pl-1">
        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={loggingOut}
          className={`${sidebarNavBase} ${sidebarNavInactive} disabled:opacity-60`}
        >
          <LogOut className="h-5 w-5" aria-hidden />
          <span className={sidebarNavLabel}>
            {loggingOut ? '…' : 'Logout'}
          </span>
        </button>
      </div>
    </nav>
    {typeof document !== 'undefined' ? createPortal(courseDropdownPanel, document.body) : courseDropdownPanel}
    </>
  );
}
