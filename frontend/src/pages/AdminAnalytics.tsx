import React, { useState, useEffect } from 'react';
import { getAuthHeaders } from '../utils/authToken';
import axios from 'axios';
import { API_URL } from '../config';
import { MobileAppShell } from '../components/common/MobileAppShell';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

interface AnalyticsData {
  userGrowth: { month: string; users: number }[];
  publishedCourses: number;
  courseEngagement: { course: string; students: number; assignments: number }[];
  systemUsage: { date: string; activeUsers: number; storageUsed: number }[];
  topCourses: { name: string; enrollment: number; completion: number }[];
  recentActivity: { type: string; description: string; timestamp: string }[];
}

function Figure({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0 px-4 py-4 sm:px-6">
      <p className="text-[15px] text-ms-muted">{label}</p>
      <p className="ms-display mt-1 text-[36px] tabular-nums leading-none text-ms-ink">{value}</p>
      <p className="mt-2 text-[15px] text-ms-muted">{detail}</p>
    </div>
  );
}

function Bars({ rows, unit }: { rows: { label: string; name?: string; value: number }[]; unit: string }) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <div>
      <div className="flex h-56 items-end gap-2" role="img" aria-label={`${unit} by period`}>
        {rows.map((row) => (
          <div key={row.label} className="flex min-w-0 flex-1 flex-col items-center justify-end">
            <span className="mb-1 text-[15px] tabular-nums text-ms-ink">{row.value}</span>
            <div
              className={`w-full max-w-[48px] rounded-t-md ${row.value > 0 ? 'bg-ms-accent' : 'bg-ms-line'}`}
              style={{ height: `${row.value > 0 ? Math.max((row.value / max) * 148, 8) : 2}px` }}
            />
            <span className="mt-2 text-[15px] text-ms-muted">{row.label}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{unit}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.name || row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminAnalytics() {
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData>({
    userGrowth: [],
    courseEngagement: [],
    publishedCourses: 0,
    systemUsage: [],
    topCourses: [],
    recentActivity: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [timeRange, setTimeRange] = useState('30d');
  const [selectedMetric, setSelectedMetric] = useState<'users' | 'activity'>('users');

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const headers = getAuthHeaders();
        const response = await axios.get(`${API_URL}/api/admin/analytics?timeRange=${timeRange}`, {
          headers,
          withCredentials: true,
        });

        if (response.data.success) {
          const statsResponse = await axios.get(`${API_URL}/api/admin/stats`, {
            headers,
            withCredentials: true,
          });
          const storageUsed = statsResponse.data.success ? statsResponse.data.data.storageUsed : 0;

          const systemUsage = response.data.data?.systemUsage;
          const systemUsageWithStorage = Array.isArray(systemUsage)
            ? systemUsage.map((usage: { date: string; activeUsers: number }) => ({
                ...usage,
                storageUsed,
              }))
            : [];

          setAnalyticsData({
            userGrowth: response.data.data.userGrowth || [],
            courseEngagement: response.data.data.courseEngagement || [],
            publishedCourses: response.data.data.publishedCourses || 0,
            systemUsage: systemUsageWithStorage || [],
            topCourses: response.data.data.topCourses || [],
            recentActivity: response.data.data.recentActivity || [],
          });
          setLoadError('');
        } else {
          setLoadError('Analytics could not be loaded. Refresh the page to try again.');
        }
      } catch {
        setLoadError('Analytics could not be loaded. Refresh the page to try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchAnalytics();
  }, [timeRange]);

  const handleExportReport = () => {
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows: string[][] = [['Section', 'Label', 'Metric', 'Value']];
    analyticsData.userGrowth.forEach((m) => rows.push(['User Growth', m.month, 'Users', String(m.users)]));
    analyticsData.courseEngagement.forEach((c) =>
      rows.push(
        ['Course Engagement', c.course, 'Students', String(c.students)],
        ['Course Engagement', c.course, 'Assignments', String(c.assignments)]
      )
    );
    analyticsData.topCourses.forEach((c) =>
      rows.push(
        ['Top Courses', c.name, 'Enrollment', String(c.enrollment)],
        ['Top Courses', c.name, 'Completion', String(c.completion)]
      )
    );
    analyticsData.systemUsage.forEach((u) =>
      rows.push(['System Usage', new Date(u.date).toLocaleDateString(), 'Active Users', String(u.activeUsers)])
    );
    const csv = rows.map((r) => r.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `analytics-report-${timeRange}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const newUsers = analyticsData.userGrowth.reduce((sum, month) => sum + month.users, 0);
  const latestUsage = analyticsData.systemUsage[analyticsData.systemUsage.length - 1];
  const storageUsed = analyticsData.systemUsage[0]?.storageUsed || 0;
  const usageStart = analyticsData.systemUsage[0]?.date;
  const usageEnd = analyticsData.systemUsage[analyticsData.systemUsage.length - 1]?.date;
  const usageRange =
    usageStart && usageEnd
      ? `${new Date(`${usageStart}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} to ${new Date(`${usageEnd}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
      : 'Each of the last 7 days.';
  const chartRows =
    selectedMetric === 'activity'
      ? analyticsData.systemUsage.map((usage) => ({
          label: String(new Date(`${usage.date}T00:00:00`).getDate()),
          name: new Date(`${usage.date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          value: usage.activeUsers,
        }))
      : analyticsData.userGrowth.map((month) => ({ label: month.month, value: month.users }));

  if (loading) {
    return (
      <MobileAppShell title="Analytics" backButtonPath="/dashboard">
        <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page px-4 pt-[88px] text-ms-ink lg:px-10 lg:pt-10">
          <p role="status" className="text-[16px] text-ms-muted">
            Loading analytics…
          </p>
        </div>
      </MobileAppShell>
    );
  }

  return (
    <MobileAppShell title="Analytics" backButtonPath="/dashboard">
      <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
          <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[68ch]">
              <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">Analytics Dashboard</h1>
              <p className="text-[17px] text-ms-muted lg:mt-3">
                New accounts, course activity, and who signed in.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div>
                <label htmlFor="analyticsPeriod" className={`${ms.label} block`}>
                  Period
                </label>
                <select
                  id="analyticsPeriod"
                  value={timeRange}
                  onChange={(e) => setTimeRange(e.target.value)}
                  className={`${ms.input} h-11 sm:w-44`}
                >
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                  <option value="1y">Last year</option>
                </select>
              </div>
              <button type="button" onClick={handleExportReport} className={`${ms.btnPrimary} h-11`}>
                Export Report
              </button>
            </div>
          </header>

          {loadError && (
            <p role="alert" className="mt-6 text-[16px] text-red-700">
              {loadError}
            </p>
          )}

          <section className={`${ms.sheet} mt-8`} aria-label="Overview">
            <div className="grid grid-cols-2 lg:grid-cols-4">
              <Figure label="New users" value={String(newUsers)} detail="Joined in the last 6 months" />
              <Figure
                label="Published courses"
                value={String(analyticsData.publishedCourses)}
                detail="Open to students now"
              />
              <Figure
                label="Active today"
                value={String(latestUsage?.activeUsers ?? 0)}
                detail="Signed in or joined today"
              />
              <Figure label="Storage used" value={`${storageUsed} GB`} detail="Files stored for this school" />
            </div>
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section className={ms.sheet} aria-labelledby="analytics-chart">
              <div className="flex flex-col gap-3 border-b border-ms-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 id="analytics-chart" className="text-[21px] font-semibold text-ms-ink">
                    {selectedMetric === 'activity' ? 'Active users' : 'New users'}
                  </h2>
                  <p className="mt-1 text-[15px] text-ms-muted">
                    {selectedMetric === 'activity' ? usageRange : 'Each of the last 6 months.'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMetric('users')}
                    aria-pressed={selectedMetric === 'users'}
                    className={selectedMetric === 'users' ? `${ms.btnPrimary} h-10 px-4` : `${ms.btnSecondary} h-10 px-4`}
                  >
                    New users
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedMetric('activity')}
                    aria-pressed={selectedMetric === 'activity'}
                    className={
                      selectedMetric === 'activity' ? `${ms.btnPrimary} h-10 px-4` : `${ms.btnSecondary} h-10 px-4`
                    }
                  >
                    Active users
                  </button>
                </div>
              </div>
              <div className="px-5 py-5">
                {chartRows.length > 0 ? (
                  <Bars rows={chartRows} unit={selectedMetric === 'activity' ? 'Active users' : 'New users'} />
                ) : (
                  <p className="py-8 text-[16px] text-ms-muted">No figures for this view yet.</p>
                )}
              </div>
            </section>

            <section className={ms.sheet} aria-labelledby="course-engagement">
              <div className="border-b border-ms-line px-5 py-4">
                <h2 id="course-engagement" className="text-[21px] font-semibold text-ms-ink">
                  Course engagement
                </h2>
                <p className="mt-1 text-[15px] text-ms-muted">Students and assignments in each published course.</p>
              </div>
              {analyticsData.courseEngagement.length > 0 ? (
                <ul className="divide-y divide-ms-line">
                  {analyticsData.courseEngagement.map((course, index) => (
                    <li key={`${course.course}-${index}`} className="flex items-start justify-between gap-4 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-[16px] font-medium text-ms-ink">{course.course}</p>
                        <p className="text-[15px] text-ms-muted">
                          {course.students} {course.students === 1 ? 'student' : 'students'}
                        </p>
                      </div>
                      <p className="shrink-0 text-[15px] tabular-nums text-ms-ink">
                        {course.assignments} {course.assignments === 1 ? 'assignment' : 'assignments'}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-8 text-[16px] text-ms-muted">No published courses to compare.</p>
              )}
            </section>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section className={ms.sheet} aria-labelledby="system-usage">
              <div className="border-b border-ms-line px-5 py-4">
                <h2 id="system-usage" className="text-[21px] font-semibold text-ms-ink">
                  System usage
                </h2>
                <p className="mt-1 text-[15px] text-ms-muted">People who signed in or joined, by day.</p>
              </div>
              {analyticsData.systemUsage.length > 0 ? (
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-ms-line text-[15px] text-ms-muted">
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 text-right font-medium">Active users</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analyticsData.systemUsage.map((usage) => (
                      <tr key={usage.date} className="border-b border-ms-line last:border-b-0">
                        <td className="px-5 py-3 text-[16px] text-ms-ink">
                          {new Date(`${usage.date}T00:00:00`).toLocaleDateString()}
                        </td>
                        <td className="px-5 py-3 text-right text-[16px] tabular-nums text-ms-ink">{usage.activeUsers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-5 py-8 text-[16px] text-ms-muted">No daily usage yet.</p>
              )}
            </section>

            <section className={ms.sheet} aria-labelledby="top-courses">
              <div className="border-b border-ms-line px-5 py-4">
                <h2 id="top-courses" className="text-[21px] font-semibold text-ms-ink">
                  Top courses
                </h2>
                <p className="mt-1 text-[15px] text-ms-muted">Published courses with the most students.</p>
              </div>
              {analyticsData.topCourses.length > 0 ? (
                <ul className="divide-y divide-ms-line">
                  {analyticsData.topCourses.map((course, index) => (
                    <li key={`${course.name}-${index}`} className="flex items-baseline justify-between gap-4 px-5 py-3">
                      <p className="min-w-0 text-[16px] font-medium text-ms-ink">{course.name}</p>
                      <p className="shrink-0 text-[15px] tabular-nums text-ms-ink">
                        {course.enrollment} enrolled
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-8 text-[16px] text-ms-muted">No published courses yet.</p>
              )}
            </section>
          </div>

          <section className={`${ms.sheet} mt-6`} aria-labelledby="recent-activity">
            <div className="border-b border-ms-line px-5 py-4">
              <h2 id="recent-activity" className="text-[21px] font-semibold text-ms-ink">
                Recent activity
              </h2>
            </div>
            {analyticsData.recentActivity.length > 0 ? (
              <ul className="divide-y divide-ms-line">
                {analyticsData.recentActivity.map((activity, index) => (
                  <li key={`${activity.type}-${index}`} className="px-5 py-3">
                    <p className="text-[16px] text-ms-ink">{activity.description}</p>
                    <p className="text-[15px] text-ms-muted">{activity.timestamp}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-8 text-[16px] text-ms-muted">No recent activity.</p>
            )}
          </section>
        </div>
      </div>
    </MobileAppShell>
  );
}
