import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Gauge, ClipboardList, Inbox, User, Calendar, Search, Users, BookOpen } from 'lucide-react';
import { useUnreadMessages } from '../../hooks/useUnreadMessages';
import { useAuth } from '../../contexts/AuthContext';
import { NavItem, ALL_NAV_OPTIONS, getDefaultNavItemIds, PLATFORM_NAV } from '../layout/NavCustomizationModal';
import { hapticNavigation } from '../../utils/hapticFeedback';
import SwipeableContainer from '../common/SwipeableContainer';
import { NavCountBadge } from '../common/NavCountBadge';
import { WaitingBadge } from '../../pages/help/WaitingCount';
import '../../styles/msTheme.css';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';

function filterBottomNavForRole(items: NavItem[], role?: string, isPhone = false): NavItem[] {
  return items.filter((item) => {
    if (role === 'platform_admin') {
      return PLATFORM_NAV.includes(item.id);
    }
    if (['help', 'help-desk', 'platform-home'].includes(item.id)) return false;
    if (item.id === 'institutions') return false;
    if (item.id === 'report') return false;
    if (item.id.startsWith('admin-') && role !== 'admin') return false;
    if (
      item.id === 'registrar' &&
      (!['admin', 'registrar', 'department_admin'].includes(role || '') || isPhone)
    ) {
      return false;
    }
    if (
      (role === 'registrar' || role === 'department_admin') &&
      !['registrar', 'inbox', 'account', 'dashboard'].includes(item.id)
    ) {
      return false;
    }
    if (item.id === 'my-course' && role !== 'teacher' && role !== 'admin') return false;
    return true;
  });
}

const BottomNav: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { unreadCount } = useUnreadMessages();
  const { user } = useAuth();
  const isPhone = usePhoneDevice();
  const [navItems, setNavItems] = useState<NavItem[]>([]);

  // Load navigation items from localStorage
  useEffect(() => {
    const loadNavItems = () => {
      try {
        // A bar saved by someone else on this device, or before Home existed, would hide parts of it.
        const saved = user?.role === 'platform_admin' ? null : localStorage.getItem('bottomNavItems');
        if (saved) {
          const savedItems = JSON.parse(saved);
          // Map saved items to NavItem format with icons
          const mappedItems = savedItems.map((item: any) => {
            const option = ALL_NAV_OPTIONS.find(opt => opt.id === item.id);
            if (option) {
              return {
                ...option,
                ...item,
                // Prefer canonical label/icon so renamed tabs update for existing users.
                label: option.label,
                icon: option.icon,
              };
            }
            return null;
          }).filter((item: NavItem | null): item is NavItem => item !== null);
          
          // Filter out 'my-course' if user is not a teacher or admin, and filter out 'account'
          const filteredItems = filterBottomNavForRole(mappedItems, user?.role, isPhone);
          
          if (filteredItems.length > 0) {
            setNavItems(filteredItems);
            return;
          }
        }
      } catch (error) {
        }
      
      // Default items
      const defaultItems = filterBottomNavForRole(
        getDefaultNavItemIds(user?.role)
          .map(id => ALL_NAV_OPTIONS.find(opt => opt.id === id))
          .filter((item): item is NavItem => item !== undefined),
        user?.role,
        isPhone
      );
      setNavItems(defaultItems);
    };

    loadNavItems();
  }, [user?.role, isPhone]);

  // Listen for storage changes to update nav items
  useEffect(() => {
    const handleStorageChange = () => {
      const saved = user?.role === 'platform_admin' ? null : localStorage.getItem('bottomNavItems');
      if (saved) {
        try {
          const savedItems = JSON.parse(saved);
          const mappedItems = savedItems.map((item: any) => {
            const option = ALL_NAV_OPTIONS.find(opt => opt.id === item.id);
            if (option) {
              return {
                ...option,
                ...item,
                // Prefer canonical label/icon so renamed tabs update for existing users.
                label: option.label,
                icon: option.icon,
              };
            }
            return null;
          }).filter((item: NavItem | null): item is NavItem => item !== null);
          
          const filteredItems = filterBottomNavForRole(mappedItems, user?.role, isPhone);
          
          if (filteredItems.length > 0) {
            setNavItems(filteredItems);
          }
        } catch (error) {
          }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    // Also listen for custom event for same-tab updates
    window.addEventListener('bottomNavUpdated', handleStorageChange);
    
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('bottomNavUpdated', handleStorageChange);
    };
  }, [user?.role, isPhone]);

  const isActive = (item: NavItem) => {
    return item.activePaths.some(path => {
      if (path === '/') {
        return location.pathname === '/' || location.pathname === '/dashboard';
      }
      return location.pathname.startsWith(path);
    });
  };

  // Find current active tab index
  const activeIndex = navItems.findIndex(item => isActive(item));
  
  // Swipe navigation handlers
  const handleSwipeLeft = () => {
    if (activeIndex < navItems.length - 1) {
      const nextItem = navItems[activeIndex + 1];
      hapticNavigation();
      navigate(nextItem.to);
    }
  };

  const handleSwipeRight = () => {
    if (activeIndex > 0) {
      const prevItem = navItems[activeIndex - 1];
      hapticNavigation();
      navigate(prevItem.to);
    }
  };

  if (navItems.length === 0) {
    return null;
  }

  const nav = (
    <nav
      className="ms-theme ms-app mobile-fixed-chrome fixed inset-x-0 bottom-0 z-[100] box-border w-screen max-w-[100vw] border-t border-ms-line bg-ms-page lg:hidden print:hidden"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
      aria-label="Mobile primary navigation"
    >
      <div className="flex h-16 items-stretch justify-around px-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item);
          const showBadge = item.id === 'inbox' && unreadCount > 0;
          const badgeCount = item.id === 'inbox' ? unreadCount : undefined;

          return (
            <Link
              key={item.id}
              to={item.to}
              onClick={() => hapticNavigation()}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-1.5 px-1 py-2 transition-colors focus-visible:![outline-offset:-2px] ${
                active
                  ? 'text-ms-accent'
                  : 'text-ms-muted'
              }`}
            >
              {active && <span className="absolute inset-x-4 top-0 h-[3px] rounded-b-sm bg-ms-accent" aria-hidden />}
              <div className="relative inline-flex items-center justify-center">
                <Icon className="h-[22px] w-[22px]" aria-hidden />
                {showBadge && badgeCount != null && (
                  <NavCountBadge count={badgeCount} variant="light" />
                )}
                {item.id === 'help-desk' && <WaitingBadge variant="light" />}
              </div>
              <span className="max-w-full truncate text-[13px] font-medium leading-none">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );

  return typeof document !== 'undefined' ? createPortal(nav, document.body) : nav;
};

export default BottomNav;

