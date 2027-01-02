import React from 'react';
import { Menu, User as UserIcon } from 'lucide-react';
import BackButton from './BackButton';

interface MobileTopNavProps {
  /**
   * Title to display in the center
   */
  title: string;
  
  /**
   * Fallback path for back button navigation
   * If not provided, back button won't be shown
   */
  backButtonPath?: string;

  /**
   * Left control — back arrow, account menu trigger, or spacer
   * @default 'back' when backButtonPath is set, otherwise 'none'
   */
  leftAction?: 'back' | 'user' | 'none';

  /** Called when leftAction is 'user' */
  onLeftActionClick?: () => void;
  
  /**
   * Custom back button label for accessibility
   */
  backButtonLabel?: string;
  
  /**
   * Right side action button
   * 'menu' - Shows hamburger menu icon
   * 'user' - Shows user icon
   * 'custom' - Use customRightAction instead
   * 'none' - No right action
   */
  rightAction?: 'menu' | 'user' | 'custom' | 'none';
  
  /**
   * Custom right action element
   */
  customRightAction?: React.ReactNode;
  
  /**
   * Callback for right action click
   */
  onRightActionClick?: () => void;
  
  /**
   * Additional className for the nav element
   */
  className?: string;
  
  /**
   * Show navigation only on mobile devices
   * @default true
   */
  mobileOnly?: boolean;
}

/**
 * Standardized Mobile Top Navigation Component
 * Provides consistent top navigation bar across all pages
 * 
 * Layout: [Back Button] [Title] [Right Action]
 */
const MobileTopNav: React.FC<MobileTopNavProps> = ({
  title,
  backButtonPath,
  backButtonLabel = 'Go back',
  leftAction,
  onLeftActionClick,
  rightAction = 'none',
  customRightAction,
  onRightActionClick,
  className = '',
  mobileOnly = true,
}) => {
  const resolvedLeftAction = leftAction ?? (backButtonPath ? 'back' : 'none');

  const renderLeftAction = () => {
    const buttonClass =
      'text-ms-ink p-2 rounded-lg hover:bg-ms-sunk transition-colors touch-manipulation min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0';

    if (resolvedLeftAction === 'back' && backButtonPath) {
      return (
        <BackButton
          fallbackPath={backButtonPath}
          className="flex-shrink-0 !border-ms-line !bg-ms-page !shadow-none"
          ariaLabel={backButtonLabel}
          alwaysShow
        />
      );
    }

    if (resolvedLeftAction === 'user') {
      return (
        <button
          type="button"
          onClick={onLeftActionClick}
          className={buttonClass}
          aria-label="Open account menu"
        >
          <UserIcon className="h-6 w-6" />
        </button>
      );
    }

    return <div className="w-10 flex-shrink-0" />;
  };
  const renderRightAction = () => {
    if (rightAction === 'none') {
      return <div className="w-10 flex-shrink-0"></div>; // Spacer for centering
    }
    
    if (rightAction === 'custom' && customRightAction) {
      return customRightAction;
    }
    
    const iconClass = "w-6 h-6";
    const buttonClass = "text-ms-ink p-2 rounded-lg hover:bg-ms-sunk transition-colors touch-manipulation min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0";
    
    if (rightAction === 'menu') {
      return (
        <button
          onClick={onRightActionClick}
          className={buttonClass}
          aria-label="Open menu"
        >
          <Menu className={iconClass} />
        </button>
      );
    }
    
    if (rightAction === 'user') {
      return (
        <button
          onClick={onRightActionClick}
          className={buttonClass}
          aria-label="Open account menu"
        >
          <UserIcon className={iconClass} />
        </button>
      );
    }
    
    return <div className="w-10 flex-shrink-0"></div>; // Fallback spacer
  };

  return (
    <nav className={`${mobileOnly ? 'lg:hidden' : ''} ms-theme ms-app fixed top-0 left-0 right-0 z-[150] border-b border-ms-line bg-ms-page text-ms-ink safe-area-inset-top ${className}`}>
      {/* Equal sides keep the title in the middle, whatever the buttons beside it. */}
      <div className="grid grid-cols-[minmax(44px,1fr)_auto_minmax(44px,1fr)] items-center gap-2 px-4 py-3">
        <div className="flex justify-start">{renderLeftAction()}</div>
        
        {/* Title */}
        <h1 className="min-w-0 truncate text-center text-lg font-semibold">
          {title}
        </h1>
        
        {/* Right Action */}
        <div className="flex justify-end">{renderRightAction()}</div>
      </div>
    </nav>
  );
};

export default MobileTopNav;

