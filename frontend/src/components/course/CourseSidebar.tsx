import React from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import '../../styles/msTheme.css';

interface NavigationItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface CourseSidebarProps {
  isMobileDevice: boolean;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
  filteredNavigationItems: NavigationItem[];
  activeSection: string;
  courseId: string;
  /** Merged onto the root `<aside>` (e.g. `print:hidden`). */
  className?: string;
}

const CourseSidebar: React.FC<CourseSidebarProps> = ({
  isMobileDevice,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  filteredNavigationItems,
  activeSection,
  courseId,
  className,
}) => {
  const navigate = useNavigate();

  return (
    <aside
      className={`ms-theme ms-app ${
        isMobileDevice
          ? 'fixed bottom-16 left-0 top-20 z-[95] w-full'
          : 'relative mr-4 mt-0 w-56 shrink-0 self-start sticky top-4 z-auto xl:mr-5 xl:w-64'
      } transition-transform duration-300 ease-in-out ${
        isMobileMenuOpen && isMobileDevice ? 'translate-x-0' : isMobileDevice ? '-translate-x-full' : 'translate-x-0'
      } bg-transparent ${className ?? ''}`}
      style={{
        height: isMobileDevice ? 'calc(100vh - 80px - 64px)' : undefined,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <nav
        className={`flex flex-col border border-ms-line bg-ms-page p-2 text-ms-ink ${
          isMobileDevice ? 'rounded-t-lg' : 'rounded-lg'
        }`}
        aria-label="Course navigation"
        style={
          isMobileDevice
            ? { height: '100%', maxHeight: '100%', overflow: 'hidden' }
            : { height: 'auto', overflow: 'visible' }
        }
        onClick={(e) => e.stopPropagation()}
      >
        {isMobileDevice && (
          <div className="mb-2 flex flex-shrink-0 items-center justify-between px-2 pt-1">
            <h3 className="text-[18px] font-semibold">Course menu</h3>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              className="rounded-md p-2 text-ms-muted hover:bg-ms-sunk hover:text-ms-ink"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div
          className={isMobileDevice ? 'min-h-0 flex-1 overflow-y-auto' : undefined}
          style={
            isMobileDevice
              ? {
                  WebkitOverflowScrolling: 'touch',
                  touchAction: 'pan-y',
                  overscrollBehavior: 'contain',
                }
              : undefined
          }
        >
          {filteredNavigationItems.map((item: NavigationItem) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-md px-3.5 py-2.5 text-left text-[16px] transition-colors ${
                  isActive
                    ? 'bg-ms-sunk font-semibold text-ms-ink'
                    : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                }`}
                onClick={() => {
                  navigate(`/courses/${courseId}/${item.id}`);
                  setIsMobileMenuOpen(false);
                }}
              >
                <item.icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-ms-accent' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </aside>
  );
};

export default CourseSidebar;
