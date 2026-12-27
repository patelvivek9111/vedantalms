import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronDown, BookOpen } from 'lucide-react';
import '../../styles/msTheme.css';

interface MobileNavigationProps {
  className?: string;
  isMobileDevice: boolean;
  course: any;
  showCourseDropdown: boolean;
  setShowCourseDropdown: (show: boolean) => void;
  user: any;
  courses: any[];
  courseId: string;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
}

const MobileNavigation: React.FC<MobileNavigationProps> = ({
  className,
  isMobileDevice,
  course,
  showCourseDropdown,
  setShowCourseDropdown,
  user,
  courses,
  courseId,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  if (!isMobileDevice) {
    return null;
  }

  return (
    <nav
      className={`ms-theme ms-app fixed left-0 right-0 top-0 z-[150] border-b border-ms-line bg-ms-page text-ms-ink safe-area-inset-top ${className ?? ''}`}
    >
      <div className="relative flex items-center justify-between px-4 py-3 gap-2">
        {/* Course Dropdown */}
        <div className="relative flex-1 max-w-[60%] min-w-0">
          <button
            onClick={() => setShowCourseDropdown(!showCourseDropdown)}
            className="flex w-full items-center justify-between rounded-md border border-ms-line bg-ms-page px-3 py-2 text-left transition-colors hover:bg-ms-sunk touch-manipulation"
            aria-label="Select course"
          >
            <span className="truncate text-[16px] font-semibold">
              {course?.catalog?.courseCode || course?.title || 'Select Course'}
            </span>
            <ChevronDown className={`h-4 w-4 text-ms-muted transition-transform ${showCourseDropdown ? 'rotate-180' : ''}`} />
          </button>
          
          {/* Course Dropdown Menu */}
          {showCourseDropdown && (
            <>
              <div
                className="fixed inset-0 bg-black bg-opacity-50 z-[151]"
                onClick={() => setShowCourseDropdown(false)}
              />
              <div className="absolute left-0 top-full z-[152] mt-2 max-h-[60vh] w-full overflow-y-auto rounded-lg border border-ms-line bg-ms-page">
                {(() => {
                  const availableCourses = courses.filter((c: any) => c.published);
                  
                  return (
                    <>
                      {availableCourses && availableCourses.length > 0 ? (
                    availableCourses.map((c: any) => (
                      <button
                        key={c._id}
                        onClick={() => {
                          setShowCourseDropdown(false);
                          navigate(`/courses/${c._id}`);
                        }}
                            className={`w-full border-b border-ms-line px-4 py-3 text-left text-[16px] transition-colors hover:bg-ms-sunk ${
                          c._id === courseId ? 'bg-ms-sunk font-semibold text-ms-ink' : 'text-ms-ink'
                        }`}
                      >
                            <div className="font-medium">{c.catalog?.courseCode || c.title}</div>
                      </button>
                    ))
                  ) : (
                    <div className="px-4 py-3 text-[16px] text-ms-muted">No courses available</div>
                      )}
                      {user?.role === 'teacher' && (
                        <>
                          {availableCourses && availableCourses.length > 0 && (
                            <div className="border-t border-ms-line"></div>
                          )}
                          <button
                            onClick={() => {
                              setShowCourseDropdown(false);
                              navigate('/teacher/courses');
                            }}
                            className={`w-full px-4 py-3 text-left text-[16px] font-medium transition-colors hover:bg-ms-sunk ${
                              location.pathname === '/teacher/courses' ? 'bg-ms-sunk text-ms-ink' : 'text-ms-ink'
                            }`}
                          >
                            My Courses
                          </button>
                        </>
                      )}
                    </>
                  );
                })()}
              </div>
            </>
          )}
        </div>
        
        <button
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="rounded-md p-2 text-ms-accent transition-colors hover:bg-ms-sunk touch-manipulation"
          aria-label="Toggle course menu"
        >
          <BookOpen className="w-6 h-6" />
        </button>
      </div>
    </nav>
  );
};

export default MobileNavigation;

