import React, { useState } from 'react';
import { Bell, BookOpen, FileText, History, Settings, UserRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import MobileTopNav from '../components/common/MobileTopNav';
import { ActivitySection } from '../components/account/ActivitySection';
import { NotificationsSection } from '../components/account/NotificationsSection';
import { ProfileSection } from '../components/account/ProfileSection';
import { SettingsSection } from '../components/account/SettingsSection';
import { useAuth } from '../contexts/AuthContext';
import '../styles/msTheme.css';

const SECTIONS = [
  { key: 'profile', label: 'Profile', icon: UserRound, Section: ProfileSection },
  { key: 'settings', label: 'Settings', icon: Settings, Section: SettingsSection },
  { key: 'notifications', label: 'Notifications', icon: Bell, Section: NotificationsSection },
  { key: 'activity', label: 'Login activity', icon: History, Section: ActivitySection },
];

const STUDENT_RECORDS = [
  { label: 'Report', to: '/reports/transcript', icon: FileText },
  { label: 'Library', to: '/my-library', icon: BookOpen },
];

const navLink = (active: boolean) =>
  `flex items-center gap-3 rounded-md px-3.5 py-3 text-[16px] leading-none transition-colors ${
    active ? 'bg-ms-sunk font-semibold text-ms-ink' : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
  }`;

/** The signed-in person's own account. `?section=` picks the part that is open. */
const AccountPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);
  const { user } = useAuth();
  const current = SECTIONS.find(({ key }) => key === searchParams.get('section')) ?? SECTIONS[0];
  const student = user?.role === 'student';

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <MobileTopNav title="Account" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
      <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

      <div className="mx-auto w-full max-w-[1240px] px-4 pb-8 pt-[80px] sm:px-6 lg:px-10 lg:pt-10">
        <h1 className="ms-display mb-8 hidden text-[44px] lg:block">Account</h1>

        <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
          <nav aria-label="Account sections" className="mb-6 lg:mb-0">
            <div className="lg:sticky lg:top-8">
              <ul className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-1">
                {SECTIONS.map(({ key, label, icon: Icon }) => {
                  const active = key === current.key;
                  return (
                    <li key={key}>
                      <Link
                        to={`/account?section=${key}`}
                        aria-current={active ? 'page' : undefined}
                        className={navLink(active)}
                      >
                        <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-ms-accent' : ''}`} aria-hidden />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {student && (
                <div className="mt-5 border-t border-ms-line pt-4">
                  <p className="mb-1 px-3.5 text-[15px] text-ms-muted">Records</p>
                  <ul className="grid grid-cols-2 gap-1 lg:grid-cols-1">
                    {STUDENT_RECORDS.map(({ label, to, icon: Icon }) => (
                      <li key={to}>
                        <Link to={to} className={navLink(false)}>
                          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </nav>

          <div className="min-w-0">
            <current.Section />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AccountPage;
