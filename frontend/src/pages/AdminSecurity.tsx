import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { API_URL } from '../config';
import { getMemoryAuthToken } from '../utils/authToken';
import { MobileAppShell } from '../components/common/MobileAppShell';
import {
  fetchSecurityConfig,
  fetchSecurityPosture,
  patchSecurityConfig,
  downloadLoginLog,
  type PostureCheck,
  type SecurityConfig,
} from '../services/adminSecurityApi';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

interface SecurityEvent {
  id: string;
  type: 'login_attempt' | 'failed_login' | 'suspicious_activity' | 'system_alert';
  description: string;
  timestamp: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  ipAddress?: string;
}

interface SecurityStats {
  totalLogins: number;
  failedLogins: number;
  suspiciousActivities: number;
  blockedIPs: number;
  securityScore: number;
}

const labelClass = `block ${ms.label}`;
const helpClass = 'mt-1.5 text-[15px] leading-normal text-ms-muted';
const sectionTitleClass = 'text-[17px] font-semibold text-ms-ink';

export function AdminSecurity() {
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [securityStats, setSecurityStats] = useState<SecurityStats>({
    totalLogins: 0,
    failedLogins: 0,
    suspiciousActivities: 0,
    blockedIPs: 0,
    securityScore: 100,
  });
  const [posture, setPosture] = useState<PostureCheck[]>([]);
  const [postureSummary, setPostureSummary] = useState({ passed: 0, total: 0 });
  const [config, setConfig] = useState<SecurityConfig | null>(null);
  const [draft, setDraft] = useState({
    passwordMinLength: 8,
    requireStrongPassword: true,
    maxLoginAttempts: 5,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState('');
  const [message, setMessage] = useState('');

  const headers = () => ({ Authorization: `Bearer ${getMemoryAuthToken()}` });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, eventsRes, postureRes, configRes] = await Promise.all([
        axios.get(`${API_URL}/api/admin/security/stats`, { headers: headers() }),
        axios.get(`${API_URL}/api/admin/security/events?limit=5`, { headers: headers() }),
        fetchSecurityPosture(),
        fetchSecurityConfig(),
      ]);

      if (statsRes.data.success) setSecurityStats(statsRes.data.data);
      if (eventsRes.data.success) setSecurityEvents(eventsRes.data.data);
      if (postureRes.success) {
        setPosture(postureRes.data.checks);
        setPostureSummary(postureRes.data.summary);
      }
      if (configRes.success) {
        setConfig(configRes.data);
        setDraft({
          passwordMinLength: configRes.data.passwordMinLength,
          requireStrongPassword: configRes.data.requireStrongPassword,
          maxLoginAttempts: configRes.data.maxLoginAttempts,
        });
      }
    } catch {
      setSecurityStats((s) => ({ ...s, securityScore: 100 }));
      setSecurityEvents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savePolicies = async () => {
    setSaving(true);
    setMessage('');
    try {
      const res = await patchSecurityConfig(draft);
      if (res.success) {
        setConfig(res.data);
        setMessage('Security policies saved.');
      }
    } catch {
      setMessage('Could not save policies.');
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (field: 'maintenanceMode' | 'disablePublicRegistration') => {
    if (!config) return;
    if (field === 'disablePublicRegistration' && config.envRegistrationLocked) return;
    setActionLoading(field);
    setMessage('');
    try {
      const res = await patchSecurityConfig({ [field]: !config[field] });
      if (res.success) {
        setConfig(res.data);
        setMessage(
          field === 'maintenanceMode'
            ? res.data.maintenanceMode
              ? 'Maintenance mode enabled.'
              : 'Maintenance mode disabled.'
            : res.data.disablePublicRegistration
              ? 'Public registration disabled.'
              : 'Public registration enabled.'
        );
      }
    } catch {
      setMessage('Action failed.');
    } finally {
      setActionLoading('');
    }
  };

  const getSecurityScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-800';
    if (score >= 60) return 'text-amber-800';
    return 'text-red-700';
  };

  if (loading) {
    return (
      <MobileAppShell title="Security" backButtonPath="/dashboard">
        <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page px-4 pt-[88px] text-ms-ink lg:px-10 lg:pt-10">
          <p role="status" className="text-[16px] text-ms-muted">
            Loading security…
          </p>
        </div>
      </MobileAppShell>
    );
  }

  const registrationLocked =
    Boolean(config?.disablePublicRegistration) || Boolean(config?.envRegistrationLocked);

  return (
    <MobileAppShell title="Security" backButtonPath="/dashboard">
      <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
          <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[68ch]">
              <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">Security Center</h1>
              <p className="text-[17px] text-ms-muted lg:mt-3">Monitor and manage system security</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-[16px] text-ms-ink">
                Security Score:{' '}
                <span className={`font-semibold tabular-nums ${getSecurityScoreColor(securityStats.securityScore)}`}>
                  {securityStats.securityScore}%
                </span>
              </p>
              <button type="button" onClick={() => void load()} className={`${ms.btnSecondary} min-h-[44px]`}>
                Refresh
              </button>
            </div>
          </header>

          {message && (
            <p role="status" className="mt-6 rounded-lg border border-ms-line bg-ms-sunk px-4 py-3 text-[16px] text-ms-ink">
              {message}
            </p>
          )}

          <section className={`${ms.sheet} mt-8`} aria-label="Security overview">
            <div className="grid grid-cols-2 lg:grid-cols-4">
              <Figure label="Total Logins" value={securityStats.totalLogins} className="border-b border-r border-ms-line lg:border-b-0" />
              <Figure label="Failed Logins (30d)" value={securityStats.failedLogins} className="border-b border-ms-line lg:border-b-0 lg:border-r" />
              <Figure label="Suspicious IPs (24h)" value={securityStats.suspiciousActivities} className="border-r border-ms-line" />
              <Figure label="Posture checks" value={`${postureSummary.passed}/${postureSummary.total}`} />
            </div>
          </section>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className={ms.sheet} aria-labelledby="security-configuration">
              <div className="border-b border-ms-line px-4 py-4 sm:px-6">
                <h2 id="security-configuration" className={sectionTitleClass}>
                  Security Configuration
                </h2>
              </div>

              <div className="px-4 py-4 sm:px-6">
                <h3 className="text-[16px] font-semibold text-ms-ink">Production posture</h3>
                <ul className="mt-3 divide-y divide-ms-line">
                  {posture.map((check) => (
                    <li key={check.label} className="flex items-start justify-between gap-4 py-3">
                      <span className="min-w-0">
                        <span className="block text-[16px] text-ms-ink">{check.label}</span>
                        <span className="mt-0.5 block text-[15px] text-ms-muted">{check.detail}</span>
                      </span>
                      <span className={`shrink-0 text-[15px] font-medium ${check.ok ? 'text-emerald-800' : 'text-amber-800'}`}>
                        {check.ok ? 'Passed' : 'Needs attention'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-4 border-t border-ms-line px-4 py-4 sm:px-6">
                <h3 className="text-[16px] font-semibold text-ms-ink">Password & login policy</h3>
                <div>
                  <label htmlFor="passwordMinLength" className={labelClass}>
                    Minimum password length
                  </label>
                  <input
                    id="passwordMinLength"
                    name="passwordMinLength"
                    type="number"
                    min={6}
                    max={128}
                    value={draft.passwordMinLength}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, passwordMinLength: parseInt(e.target.value, 10) || 8 }))
                    }
                    className={ms.input}
                  />
                </div>
                <div>
                  <label htmlFor="maxLoginAttempts" className={labelClass}>
                    Max failed logins (15 min lockout)
                  </label>
                  <input
                    id="maxLoginAttempts"
                    name="maxLoginAttempts"
                    type="number"
                    min={3}
                    max={20}
                    value={draft.maxLoginAttempts}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, maxLoginAttempts: parseInt(e.target.value, 10) || 5 }))
                    }
                    className={ms.input}
                  />
                </div>
                <label className="flex items-start gap-2 text-[16px] text-ms-ink">
                  <input
                    id="requireStrongPassword"
                    name="requireStrongPassword"
                    type="checkbox"
                    checked={draft.requireStrongPassword}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, requireStrongPassword: e.target.checked }))
                    }
                    className="mt-1 h-4 w-4 rounded border-ms-line text-ms-accent focus:ring-ms-accent"
                  />
                  Require letter + number in passwords
                </label>
                {config?.passwordPolicyHint && <p className={helpClass}>{config.passwordPolicyHint}</p>}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void savePolicies()}
                  className={`${ms.btnPrimary} min-h-[44px]`}
                >
                  {saving ? 'Saving…' : 'Save policies'}
                </button>
              </div>
            </section>

            <section className={ms.sheet} aria-labelledby="recent-security-events">
              <div className="border-b border-ms-line px-4 py-4 sm:px-6">
                <h2 id="recent-security-events" className={sectionTitleClass}>
                  Recent Security Events
                </h2>
              </div>
              {securityEvents.length === 0 ? (
                <p className="px-4 py-8 text-center text-[16px] text-ms-muted sm:px-6">
                  No security events in the last 30 days
                </p>
              ) : (
                <ul className="divide-y divide-ms-line">
                  {securityEvents.map((event) => (
                    <li key={event.id} className="px-4 py-4 sm:px-6">
                      <p className="text-[16px] font-medium text-ms-ink">{event.description}</p>
                      <p className="mt-1 text-[15px] text-ms-muted">
                        {new Date(event.timestamp).toLocaleString()}
                        {event.ipAddress ? ` · ${event.ipAddress}` : ''}
                        {` · ${severityLabel(event.severity)}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className={`${ms.sheet} mt-6`} aria-labelledby="security-actions">
            <div className="border-b border-ms-line px-4 py-4 sm:px-6">
              <h2 id="security-actions" className={sectionTitleClass}>
                Security Actions
              </h2>
            </div>
            <div className="divide-y divide-ms-line">
              <ActionRow
                title="Export signed login log"
                description="Download a 90-day CSV with hash and HMAC verification."
                loading={actionLoading === 'export'}
                onClick={async () => {
                  setActionLoading('export');
                  try {
                    await downloadLoginLog(90);
                    setMessage('Signed login log downloaded.');
                  } catch {
                    setMessage('Export failed.');
                  } finally {
                    setActionLoading('');
                  }
                }}
              />
              <ActionRow
                title={config?.maintenanceMode ? 'Disable maintenance' : 'Enable maintenance'}
                description="Block non-admin API traffic, logins, and new signups."
                loading={actionLoading === 'maintenanceMode'}
                onClick={() => void toggleFlag('maintenanceMode')}
                active={config?.maintenanceMode}
              />
              <ActionRow
                title={registrationLocked ? 'Unlock registration' : 'Lock public registration'}
                description={
                  config?.envRegistrationLocked
                    ? 'Also locked via DISABLE_PUBLIC_REGISTRATION env on server.'
                    : 'Only admins can create new users when locked.'
                }
                loading={actionLoading === 'disablePublicRegistration'}
                onClick={() => void toggleFlag('disablePublicRegistration')}
                active={registrationLocked}
                disabled={Boolean(config?.envRegistrationLocked)}
              />
            </div>
          </section>
        </div>
      </div>
    </MobileAppShell>
  );
}

function severityLabel(severity: SecurityEvent['severity']) {
  if (severity === 'low') return 'Low';
  if (severity === 'medium') return 'Medium';
  if (severity === 'high') return 'High';
  return 'Critical';
}

function Figure({ label, value, className = '' }: { label: string; value: number | string; className?: string }) {
  return (
    <div className={`px-4 py-4 sm:px-6 ${className}`}>
      <p className="text-[15px] text-ms-muted">{label}</p>
      <p className="mt-1 text-[28px] font-semibold tabular-nums leading-none text-ms-ink">{value}</p>
    </div>
  );
}

function ActionRow({
  title,
  description,
  onClick,
  loading,
  active,
  disabled,
}: {
  title: string;
  description: string;
  onClick: () => void;
  loading?: boolean;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="min-w-0">
        <p className="text-[16px] font-semibold text-ms-ink">{title}</p>
        <p className="mt-1 text-[15px] text-ms-muted">{description}</p>
        {active && <p className="mt-1 text-[15px] font-medium text-amber-800">Currently on</p>}
      </div>
      <button
        type="button"
        disabled={loading || disabled}
        onClick={onClick}
        className={`${ms.btnSecondary} min-h-[44px] shrink-0`}
      >
        {loading ? 'Working…' : title}
      </button>
    </div>
  );
}
