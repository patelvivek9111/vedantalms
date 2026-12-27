import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import axios from 'axios';
import { API_URL } from '../config';
import { getAuthHeaders } from '../utils/authToken';
import { MobileAppShell } from '../components/common/MobileAppShell';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

/** How often to refresh stats & activity while the dashboard is open */
const DASHBOARD_POLL_MS = 15_000;

interface SystemStats {
  totalUsers: number;
  totalCourses: number;
  activeUsers: number;
  systemHealth: 'excellent' | 'good' | 'warning' | 'critical';
  storageUsed: number;
  storageTotal: number;
}

interface RecentActivity {
  id: string;
  type: 'user_registration' | 'course_creation' | 'assignment_submission' | 'system_alert';
  description: string;
  timestamp: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
}

const ACTIONS = [
  { to: '/admin/users', title: 'User management', detail: 'Manage users, roles, and permissions.' },
  { to: '/admin/courses', title: 'Course oversight', detail: 'Monitor and manage all courses.' },
  { to: '/admin/analytics', title: 'Analytics', detail: 'System analytics and reports.' },
  { to: '/admin/settings', title: 'System settings', detail: 'Configure system parameters.' },
  { to: '/admin/security', title: 'Security', detail: 'Security settings and monitoring.' },
  { to: '/admin/accounts', title: 'Sub-accounts', detail: 'Departments and campus tree.' },
  { to: '/registrar', title: 'Office', detail: 'Students, terms, grades, and reports.' },
  { to: '/admin/backup', title: 'Backup and recovery', detail: 'Data backup and system recovery.' },
];

function Figure({ label, value, to }: { label: string; value: string; to?: string }) {
  const body = (
    <>
      <p className="text-[15px] text-ms-muted">{label}</p>
      <p className="ms-display mt-1 text-[36px] tabular-nums leading-none text-ms-ink">{value}</p>
    </>
  );
  if (!to) return <div className="min-w-0 px-4 py-4 sm:px-6">{body}</div>;
  return (
    <Link to={to} className="min-w-0 px-4 py-4 transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2 sm:px-6">
      {body}
    </Link>
  );
}

function healthClass(health: SystemStats['systemHealth']) {
  if (health === 'critical') return 'text-red-700';
  if (health === 'warning') return 'text-amber-800';
  return 'text-ms-ink';
}

export function AdminDashboard() {
  const { user } = useAuth();
  const [systemStats, setSystemStats] = useState<SystemStats>({
    totalUsers: 0,
    totalCourses: 0,
    activeUsers: 0,
    systemHealth: 'good',
    storageUsed: 0,
    storageTotal: 1000,
  });
  const [recentActivity, setRecentActivity] = useState<RecentActivity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const load = async (isInitial: boolean) => {
      try {
        const headers = getAuthHeaders();
        const statsResponse = await axios.get(`${API_URL}/api/admin/stats`, { headers, withCredentials: true });
        const statsPayload = statsResponse.data;
        const stats = statsPayload?.data ?? statsPayload;
        if (!cancelled && statsPayload?.success === true && stats && typeof stats === 'object') {
          setSystemStats({
            totalUsers: Number(stats.totalUsers) || 0,
            totalCourses: Number(stats.totalCourses) || 0,
            activeUsers: Number(stats.activeUsers) || 0,
            systemHealth: (['excellent', 'good', 'warning', 'critical'] as const).includes(stats.systemHealth)
              ? stats.systemHealth
              : 'good',
            storageUsed: Number(stats.storageUsed) || 0,
            storageTotal: Number(stats.storageTotal) > 0 ? Number(stats.storageTotal) : 1000,
          });
        }

        const activityResponse = await axios.get(`${API_URL}/api/admin/activity?limit=10`, {
          headers,
          withCredentials: true,
        });
        const actPayload = activityResponse.data;
        const activities = actPayload?.data ?? actPayload;
        if (!cancelled && actPayload?.success === true && Array.isArray(activities)) {
          setRecentActivity(activities);
        }
      } catch {
        // Keep previous values on error
      } finally {
        if (!cancelled && isInitial) setLoading(false);
      }
    };

    void load(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(false);
    }, DASHBOARD_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !cancelled) void load(false);
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const storagePercent =
    systemStats.storageTotal > 0
      ? Math.min(100, Math.round((systemStats.storageUsed / systemStats.storageTotal) * 100))
      : 0;

  const actions =
    user?.role === 'platform_admin'
      ? [
          ...ACTIONS.slice(0, 5),
          { to: '/admin/institutions', title: 'Institutions', detail: 'Add schools and tenants.' },
          ...ACTIONS.slice(5),
        ]
      : ACTIONS;

  return (
    <MobileAppShell title="Admin">
      <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-[68ch]">
              <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">Admin</h1>
              <p className="text-[17px] text-ms-muted lg:mt-3">School overview, recent changes, and the tools to manage them.</p>
            </div>
            {!loading && (
              <p className={`text-[16px] font-medium ${healthClass(systemStats.systemHealth)}`}>
                System status: {systemStats.systemHealth}
              </p>
            )}
          </header>

          {loading ? (
            <p role="status" className="mt-8 text-[16px] text-ms-muted">
              Loading the overview…
            </p>
          ) : (
            <>
              <section className={`${ms.sheet} mt-8`} aria-labelledby="admin-overview">
                <h2 id="admin-overview" className="sr-only">
                  Overview
                </h2>
                <div className="grid grid-cols-3 divide-x divide-ms-line">
                  <Figure label="Users" value={systemStats.totalUsers.toLocaleString()} to="/admin/users" />
                  <Figure label="Courses" value={systemStats.totalCourses.toLocaleString()} to="/admin/courses" />
                  <Figure label="Active now" value={systemStats.activeUsers.toLocaleString()} />
                </div>
                <div className="border-t border-ms-line px-4 py-4 sm:px-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-[16px] font-medium text-ms-ink">Storage</p>
                    <p className="text-[15px] tabular-nums text-ms-muted">
                      {systemStats.storageUsed} GB of {systemStats.storageTotal} GB · {storagePercent}%
                    </p>
                  </div>
                  <div
                    className="mt-3 h-2.5 overflow-hidden rounded-md bg-ms-sunk"
                    role="meter"
                    aria-label="Storage used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={storagePercent}
                  >
                    <div
                      className="h-full bg-ms-accent"
                      style={{ width: `${storagePercent === 0 ? 0 : Math.max(storagePercent, 2)}%` }}
                    />
                  </div>
                </div>
              </section>

              <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <section className={`${ms.sheet} order-2 lg:order-1`} aria-labelledby="admin-activity">
                  <div className="flex items-baseline justify-between gap-3 border-b border-ms-line px-5 py-4 sm:px-6">
                    <h2 id="admin-activity" className="text-[21px] font-semibold">
                      Recent activity
                    </h2>
                    {recentActivity.length > 0 && (
                      <p className="text-[15px] tabular-nums text-ms-muted">{recentActivity.length}</p>
                    )}
                  </div>
                  {recentActivity.length === 0 ? (
                    <p className="px-5 py-6 text-[16px] text-ms-muted sm:px-6">No recent activity.</p>
                  ) : (
                    <ul className="divide-y divide-ms-line">
                      {recentActivity.map((activity) => (
                        <li key={activity.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-6">
                          <p className="min-w-0 text-[16px] leading-snug text-ms-ink">{activity.description}</p>
                          <p className="shrink-0 text-[15px] text-ms-muted">{activity.timestamp}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={`${ms.sheet} order-1 lg:order-2 lg:sticky lg:top-8`} aria-labelledby="admin-controls">
                  <h2 id="admin-controls" className="border-b border-ms-line px-5 py-4 text-[21px] font-semibold">
                    Controls
                  </h2>
                  <ul className="divide-y divide-ms-line">
                    {actions.map((action) => (
                      <li key={action.to}>
                        <Link
                          to={action.to}
                          className="flex w-full flex-col gap-0.5 px-5 py-3.5 transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2"
                        >
                          <span className="text-[16px] font-medium text-ms-ink">{action.title}</span>
                          <span className="text-[15px] leading-snug text-ms-muted">{action.detail}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </MobileAppShell>
  );
}
