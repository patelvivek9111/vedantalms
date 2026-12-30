import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { Mail, RefreshCw, Eye, EyeOff } from 'lucide-react';
import BrandingSettingsTab from '../components/admin/BrandingSettingsTab';
import InstitutionGradingPolicyTab from '../components/admin/InstitutionGradingPolicyTab';
import AcademicSettingsTab from '../components/admin/AcademicSettingsTab';
import OpsDashboardPanel from '../components/admin/OpsDashboardPanel';
import AdminRecoveryCenter from '../components/admin/AdminRecoveryCenter';
import { MobileAppShell } from '../components/common/MobileAppShell';
import { ConfirmDialog } from '../design-system';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

interface SystemConfig {
  general: {
    siteName: string;
    siteDescription: string;
    maintenanceMode: boolean;
    maxFileSize: number;
    allowedFileTypes: string[];
  };
  security: {
    passwordMinLength: number;
    requireStrongPassword: boolean;
    sessionTimeout: number;
    maxLoginAttempts: number;
    enableTwoFactor: boolean;
  };
  email: {
    smtpHost: string;
    smtpPort: number;
    smtpUser: string;
    smtpPassword: string;
    fromEmail: string;
    fromName: string;
  };
  storage: {
    maxStoragePerUser: number;
    compressionEnabled: boolean;
    backupFrequency: string;
    retentionDays: number;
    deletedBlobRetentionDays?: number;
    deletedFileRetentionDays?: number;
    zipRetentionHours?: number;
  };
  academic?: Record<string, unknown>;
  messaging?: Record<string, unknown>;
}

const SHARED_SAVE_TABS = new Set(['general', 'security', 'email', 'storage']);

const TABS = [
  { id: 'general', label: 'General' },
  { id: 'branding', label: 'Branding' },
  { id: 'security', label: 'Security' },
  { id: 'email', label: 'Email' },
  { id: 'storage', label: 'Storage' },
  { id: 'grading', label: 'Grading' },
  { id: 'academic', label: 'Academic' },
  { id: 'operations', label: 'Operations' },
] as const;

const inputClass = ms.input;
const labelClass = `block ${ms.label}`;
const helpClass = 'mt-1.5 text-[15px] leading-normal text-ms-muted';
const sectionTitleClass = 'text-[17px] font-semibold text-ms-ink';
const headingClass = 'text-[21px] font-semibold text-ms-ink';
const leadClass = 'mt-1 text-[16px] text-ms-muted';
const checkClass = 'mt-1 h-4 w-4 rounded border-ms-line text-ms-accent focus:ring-ms-accent';
const checkLabelClass = 'text-[16px] font-medium text-ms-ink';

function normalizeSettingsFromApi(data: SystemConfig): SystemConfig {
  const email = { ...(data.email || ({} as SystemConfig['email'])) };
  return {
    ...data,
    email: {
      smtpHost: email.smtpHost || '',
      smtpPort: Number(email.smtpPort) || 587,
      smtpUser: email.smtpUser || '',
      smtpPassword: '',
      fromEmail: email.fromEmail || '',
      fromName: email.fromName || 'MySl8te',
    },
  };
}

function buildSettingsPayload(config: SystemConfig) {
  const email = { ...config.email };
  const typedPassword = String(email.smtpPassword || '').trim();
  // Blank or leftover mask ⇒ keep existing SMTP password on the server.
  if (!typedPassword || /^\*+$/.test(typedPassword)) {
    delete (email as { smtpPassword?: string }).smtpPassword;
  } else {
    email.smtpPassword = typedPassword;
  }
  const port = Number(email.smtpPort);
  email.smtpPort = Number.isFinite(port) && port > 0 ? port : 587;

  return {
    general: {
      ...config.general,
      allowedFileTypes: (config.general.allowedFileTypes || [])
        .map((type) => String(type || '').trim().replace(/^\./, ''))
        .filter(Boolean),
    },
    security: config.security,
    email,
    storage: config.storage,
    ...(config.academic ? { academic: config.academic } : {}),
    ...(config.messaging ? { messaging: config.messaging } : {}),
  };
}

function sharedSettingsSnapshot(config: SystemConfig) {
  return JSON.stringify({
    general: {
      ...config.general,
      allowedFileTypes: (config.general.allowedFileTypes || [])
        .map((type) => String(type || '').trim())
        .filter(Boolean),
    },
    security: config.security,
    email: {
      ...config.email,
      smtpPassword: String(config.email.smtpPassword || '').trim(),
    },
    storage: config.storage,
  });
}

function parseNumberInput(raw: string, fallback: number) {
  const next = Number.parseInt(raw, 10);
  return Number.isFinite(next) ? next : fallback;
}

function StatusMessage({
  message,
}: {
  message: { type: 'success' | 'error'; text: string } | null;
}) {
  if (!message) return null;
  return (
    <div
      role="status"
      className={`rounded-lg border px-4 py-2 text-[16px] ${
        message.type === 'success'
          ? 'border-green-200 bg-green-50 text-green-800'
          : 'border-red-200 bg-red-50 text-red-800'
      }`}
    >
      {message.text}
    </div>
  );
}

export function AdminSystemSettings() {
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [fileTypesText, setFileTypesText] = useState('');
  const [smtpPasswordConfigured, setSmtpPasswordConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [activeTab, setActiveTab] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get('tab');
    return TABS.some((tab) => tab.id === asked) ? String(asked) : 'general';
  });
  const [showPassword, setShowPassword] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [emailTestMessage, setEmailTestMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showFileRecovery, setShowFileRecovery] = useState(false);
  const [confirmMaintenance, setConfirmMaintenance] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const successTimer = useRef<number | null>(null);

  const dirty = useMemo(() => {
    if (!config || !savedSnapshot) return false;
    return sharedSettingsSnapshot({
      ...config,
      general: {
        ...config.general,
        allowedFileTypes: fileTypesText.split(',').map((type) => type.trim()).filter(Boolean),
      },
    }) !== savedSnapshot;
  }, [config, fileTypesText, savedSnapshot]);

  useUnsavedChangesGuard(dirty);

  useEffect(() => {
    if (activeTab !== 'operations') {
      setShowFileRecovery(false);
      return;
    }
    const id = window.setTimeout(() => setShowFileRecovery(true), 100);
    return () => window.clearTimeout(id);
  }, [activeTab]);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await api.get('/admin/settings');

        if (response.data.success) {
          const raw = response.data.data;
          const next = normalizeSettingsFromApi(raw);
          setSmtpPasswordConfigured(Boolean(raw?.email?.smtpPassword));
          setConfig(next);
          setFileTypesText((next.general.allowedFileTypes || []).join(', '));
          setSavedSnapshot(sharedSettingsSnapshot(next));
        }
      } catch {
        setSaveMessage({ type: 'error', text: 'Failed to load system settings' });
      } finally {
        setLoading(false);
      }
    };

    fetchSettings();
    return () => {
      if (successTimer.current) window.clearTimeout(successTimer.current);
    };
  }, []);

  const handleConfigChange = (section: keyof SystemConfig, field: string, value: unknown) => {
    if (!config) return;

    setConfig((prev) => ({
      ...prev!,
      [section]: {
        ...prev![section],
        [field]: value,
      },
    }));
    if (saveMessage?.type === 'success') setSaveMessage(null);
  };

  const showSuccess = (text: string) => {
    setSaveMessage({ type: 'success', text });
    if (successTimer.current) window.clearTimeout(successTimer.current);
    successTimer.current = window.setTimeout(() => setSaveMessage(null), 6000);
  };

  const handleSave = async () => {
    if (!config || saving) return;

    setSaving(true);
    setSaveMessage(null);
    try {
      const nextConfig = {
        ...config,
        general: {
          ...config.general,
          allowedFileTypes: fileTypesText.split(','),
        },
      };
      const payload = buildSettingsPayload(nextConfig);
      const passwordChanging = Boolean(payload.email.smtpPassword);
      const response = await api.put('/admin/settings', payload);
      if (response.data?.data) {
        const raw = response.data.data;
        const next = normalizeSettingsFromApi(raw);
        if (passwordChanging) setSmtpPasswordConfigured(true);
        else setSmtpPasswordConfigured(Boolean(raw?.email?.smtpPassword) || smtpPasswordConfigured);
        setConfig(next);
        setFileTypesText((next.general.allowedFileTypes || []).join(', '));
        setSavedSnapshot(sharedSettingsSnapshot(next));
      }
      showSuccess(
        passwordChanging
          ? 'Settings saved successfully (SMTP password updated).'
          : 'Settings saved successfully!'
      );
    } catch (error: any) {
      const status = error.response?.status;
      const message =
        status === 401 || status === 403
          ? 'Session expired or not authorized. Sign in again, then retry Save.'
          : error.response?.data?.message || 'Failed to save settings';
      setSaveMessage({ type: 'error', text: message });
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    if (!config || testingEmail || saving) return;

    setTestingEmail(true);
    setEmailTestMessage(null);
    try {
      const response = await api.post('/admin/settings/test-email', buildSettingsPayload(config).email);

      if (response.data.success) {
        setEmailTestMessage({ type: 'success', text: response.data.message });
      } else {
        setEmailTestMessage({
          type: 'error',
          text: response.data.message || 'Failed to test email configuration',
        });
      }
    } catch (error: any) {
      const status = error.response?.status;
      setEmailTestMessage({
        type: 'error',
        text:
          status === 401 || status === 403
            ? 'Session expired or not authorized. Sign in again, then retry the test.'
            : error.response?.data?.message || 'Failed to test email configuration',
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const activateTab = (tabId: string, focus = false) => {
    setActiveTab(tabId);
    if (!focus) return;
    const index = TABS.findIndex((tab) => tab.id === tabId);
    tabRefs.current[index]?.focus();
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    else return;
    event.preventDefault();
    activateTab(TABS[nextIndex].id, true);
  };

  if (loading) {
    return (
      <MobileAppShell title="Settings" backButtonPath="/dashboard">
        <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page px-4 pt-[88px] text-ms-ink lg:px-10 lg:pt-10" role="status" aria-live="polite">
          <p className="text-[16px] text-ms-muted">Loading system settings…</p>
        </div>
      </MobileAppShell>
    );
  }

  if (!config) {
    return (
      <MobileAppShell title="Settings" backButtonPath="/dashboard">
        <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page px-4 pt-[88px] text-ms-ink lg:px-10 lg:pt-10">
          <p className="text-[16px] text-red-700" role="alert">
            Failed to load system settings. Please refresh the page.
          </p>
        </div>
      </MobileAppShell>
    );
  }

  const showSharedSave = SHARED_SAVE_TABS.has(activeTab);

  return (
    <MobileAppShell title="Settings" backButtonPath="/dashboard">
      <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[68ch]">
            <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">System Settings</h1>
            <p className="text-[17px] text-ms-muted lg:mt-3">Institution name, sign-in rules, mail, storage, and school defaults.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {dirty && (
              <p className="text-[16px] text-amber-800" role="status">
                Unsaved changes
              </p>
            )}
            <StatusMessage message={saveMessage} />
            {showSharedSave && (
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className={`${ms.btnPrimary} w-full sm:w-auto`}
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            )}
          </div>
        </div>

        <div className="mt-6 lg:hidden">
          <label htmlFor="settings-tab-select" className={labelClass}>
            Settings section
          </label>
          <select
            id="settings-tab-select"
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value)}
            className={inputClass}
          >
            {TABS.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-6 hidden border-b border-ms-line lg:block">
          <div aria-label="System settings sections" className="flex flex-wrap gap-x-1">
            {TABS.map((tab, index) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  aria-controls={`settings-panel-${tab.id}`}
                  onClick={() => activateTab(tab.id)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                  className={`min-h-[44px] border-b-2 px-3 text-[16px] font-medium ${
                    selected
                      ? 'border-ms-accent text-ms-ink'
                      : 'border-transparent text-ms-muted hover:text-ms-ink'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className={`${ms.sheet} mt-6`}
          id={`settings-panel-${activeTab}`}
          aria-labelledby={`settings-tab-${activeTab}`}
        >
          {activeTab === 'general' && (
            <div className="p-4 sm:p-6 space-y-6">
              <div>
                <h3 className={headingClass}>General Settings</h3>
                <p className={leadClass}>
                  Institution name, upload limits, and whether the site is open.
                </p>
              </div>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Institution</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="siteName" className={labelClass}>Site Name</label>
                    <input
                      id="siteName"
                      name="siteName"
                      type="text"
                      value={config.general.siteName}
                      onChange={(e) => handleConfigChange('general', 'siteName', e.target.value)}
                      className={inputClass}
                    />
                    <p className={helpClass}>
                      Institution display name (synced with Account name and login brand).
                    </p>
                  </div>

                  <div>
                    <label htmlFor="siteDescription" className={labelClass}>Site Description</label>
                    <input
                      id="siteDescription"
                      name="siteDescription"
                      type="text"
                      value={config.general.siteDescription}
                      onChange={(e) => handleConfigChange('general', 'siteDescription', e.target.value)}
                      className={inputClass}
                    />
                    <p className={helpClass}>Short description saved with the institution name.</p>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Uploads</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="maxFileSize" className={labelClass}>Maximum File Size (MB)</label>
                    <input
                      id="maxFileSize"
                      name="maxFileSize"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.general.maxFileSize) ? config.general.maxFileSize : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'general',
                          'maxFileSize',
                          parseNumberInput(e.target.value, config.general.maxFileSize)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Largest upload allowed for this institution, in megabytes.</p>
                  </div>

                  <div>
                    <label htmlFor="allowedFileTypes" className={labelClass}>Allowed File Types</label>
                    <input
                      id="allowedFileTypes"
                      name="allowedFileTypes"
                      type="text"
                      value={fileTypesText}
                      onChange={(e) => setFileTypesText(e.target.value)}
                      className={inputClass}
                      placeholder="pdf, doc, docx, jpg, png, mp4, mov"
                    />
                    <p className={helpClass}>Comma-separated extensions. Spaces around commas are ignored when you save.</p>
                  </div>
                </div>
              </section>

              <section className="space-y-3">
                <h4 className={sectionTitleClass}>Availability</h4>
                <div className="flex items-start space-x-3">
                  <input
                    type="checkbox"
                    id="maintenanceMode"
                    checked={config.general.maintenanceMode}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setConfirmMaintenance(true);
                        return;
                      }
                      handleConfigChange('general', 'maintenanceMode', false);
                    }}
                    className={checkClass}
                  />
                  <div>
                    <label htmlFor="maintenanceMode" className={checkLabelClass}>
                      Enable Maintenance Mode
                    </label>
                    <p className={helpClass}>
                      People who are not institution admins cannot sign in. Registration is unavailable until this is turned off. Save Changes to apply.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="p-4 sm:p-6 space-y-6">
              <div>
                <h3 className={headingClass}>Security Settings</h3>
                <p className={leadClass}>
                  Password rules, session length, and sign-in lockout for this institution.
                </p>
              </div>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Passwords</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="securityPasswordMinLength" className={labelClass}>Minimum Password Length</label>
                    <input
                      id="securityPasswordMinLength"
                      name="securityPasswordMinLength"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.security.passwordMinLength) ? config.security.passwordMinLength : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'security',
                          'passwordMinLength',
                          parseNumberInput(e.target.value, config.security.passwordMinLength)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>New passwords must be at least this many characters.</p>
                  </div>
                </div>
                <div className="flex items-start space-x-3">
                  <input
                    type="checkbox"
                    id="requireStrongPassword"
                    checked={config.security.requireStrongPassword}
                    onChange={(e) => handleConfigChange('security', 'requireStrongPassword', e.target.checked)}
                    className={checkClass}
                  />
                  <div>
                    <label htmlFor="requireStrongPassword" className={checkLabelClass}>
                      Require Strong Passwords
                    </label>
                    <p className={helpClass}>Passwords must include at least one letter and one number.</p>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Sessions and lockout</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="sessionTimeout" className={labelClass}>Session Timeout (minutes)</label>
                    <input
                      id="sessionTimeout"
                      name="sessionTimeout"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.security.sessionTimeout) ? config.security.sessionTimeout : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'security',
                          'sessionTimeout',
                          parseNumberInput(e.target.value, config.security.sessionTimeout)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>
                      Controls login session length for this institution (JWT + cookie). Applies on next login.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="securityMaxLoginAttempts" className={labelClass}>Maximum Login Attempts</label>
                    <input
                      id="securityMaxLoginAttempts"
                      name="securityMaxLoginAttempts"
                      type="number"
                      min={3}
                      max={20}
                      value={Number.isFinite(config.security.maxLoginAttempts) ? config.security.maxLoginAttempts : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'security',
                          'maxLoginAttempts',
                          parseNumberInput(e.target.value, config.security.maxLoginAttempts)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Failed sign-ins allowed before lockout. Saved values are kept between 3 and 20.</p>
                  </div>
                </div>
              </section>

              <section className="border-t border-ms-line pt-5">
                <p className={checkLabelClass}>Two-Factor Authentication</p>
                <p className={helpClass}>
                  Unavailable. MFA requires a full TOTP enrollment flow and is not available yet.
                </p>
              </section>
            </div>
          )}

          {activeTab === 'email' && (
            <div className="p-4 sm:p-6 space-y-6">
              <div>
                <h3 className={headingClass}>Email Configuration</h3>
                <p className={leadClass}>
                  Outgoing mail server and the sender shown on institution email.
                </p>
              </div>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Mail server</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="smtpHost" className={labelClass}>SMTP Host</label>
                    <input
                      id="smtpHost"
                      name="smtpHost"
                      type="text"
                      value={config.email.smtpHost}
                      onChange={(e) => handleConfigChange('email', 'smtpHost', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="smtpPort" className={labelClass}>SMTP Port</label>
                    <input
                      id="smtpPort"
                      name="smtpPort"
                      type="number"
                      value={Number.isFinite(config.email.smtpPort) ? config.email.smtpPort : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'email',
                          'smtpPort',
                          parseNumberInput(e.target.value, config.email.smtpPort || 587)
                        )
                      }
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="smtpUser" className={labelClass}>SMTP Username</label>
                    <input
                      id="smtpUser"
                      name="smtpUser"
                      autoComplete="username"
                      type="text"
                      value={config.email.smtpUser}
                      onChange={(e) => handleConfigChange('email', 'smtpUser', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="smtpPassword" className={labelClass}>
                      SMTP Password
                    </label>
                    <div className="relative">
                      <input
                        id="smtpPassword"
                        name="smtpPassword"
                        autoComplete="new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={config.email.smtpPassword}
                        placeholder={
                          smtpPasswordConfigured
                            ? 'Leave blank to keep current password'
                            : 'Enter SMTP password'
                        }
                        onChange={(e) => handleConfigChange('email', 'smtpPassword', e.target.value)}
                        className={`${inputClass} pr-12`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide SMTP password' : 'Show SMTP password'}
                        className="absolute inset-y-0 right-0 flex min-w-[44px] items-center justify-center"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4 text-ms-muted" /> : <Eye className="h-4 w-4 text-ms-muted" />}
                      </button>
                    </div>
                    <p className={helpClass}>
                      {smtpPasswordConfigured
                        ? 'A password is already saved. Type a new one only if you want to replace it, then click Save Changes.'
                        : 'Required for sending mail. Save after entering it.'}
                    </p>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Sender</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="fromEmail" className={labelClass}>From Email</label>
                    <input
                      id="fromEmail"
                      name="fromEmail"
                      type="email"
                      value={config.email.fromEmail}
                      onChange={(e) => handleConfigChange('email', 'fromEmail', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="fromName" className={labelClass}>From Name</label>
                    <input
                      id="fromName"
                      name="fromName"
                      type="text"
                      value={config.email.fromName}
                      onChange={(e) => handleConfigChange('email', 'fromName', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>
              </section>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void handleTestEmail()}
                  disabled={testingEmail || saving}
                  className={`${ms.btnSecondary} gap-2`}
                >
                  {testingEmail ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  <span>{testingEmail ? 'Testing...' : 'Test Email Configuration'}</span>
                </button>
                <StatusMessage message={emailTestMessage} />
              </div>
            </div>
          )}

          {activeTab === 'storage' && (
            <div className="p-4 sm:p-6 space-y-6">
              <div>
                <h3 className={headingClass}>Storage Settings</h3>
                <p className={leadClass}>
                  Soft limits for this institution. The platform plan quota is the hard ceiling and cannot be exceeded.
                </p>
              </div>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Quota and backups</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="maxStoragePerUser" className={labelClass}>Maximum Storage per User (GB)</label>
                    <input
                      id="maxStoragePerUser"
                      name="maxStoragePerUser"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.storage.maxStoragePerUser) ? config.storage.maxStoragePerUser : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'storage',
                          'maxStoragePerUser',
                          parseNumberInput(e.target.value, config.storage.maxStoragePerUser)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Soft per-user limit in gigabytes. The platform plan quota still applies.</p>
                  </div>

                  <div>
                    <label htmlFor="backupFrequency" className={labelClass}>Backup Frequency</label>
                    <select
                      id="backupFrequency"
                      name="backupFrequency"
                      value={config.storage.backupFrequency}
                      onChange={(e) => handleConfigChange('storage', 'backupFrequency', e.target.value)}
                      className={inputClass}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                    <p className={helpClass}>Saved backup schedule for this institution.</p>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h4 className={sectionTitleClass}>Retention</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div>
                    <label htmlFor="retentionDays" className={labelClass}>Retention Days</label>
                    <input
                      id="retentionDays"
                      name="retentionDays"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.storage.retentionDays) ? config.storage.retentionDays : ''}
                      onChange={(e) =>
                        handleConfigChange(
                          'storage',
                          'retentionDays',
                          parseNumberInput(e.target.value, config.storage.retentionDays)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>General retention value saved with storage settings.</p>
                  </div>
                  <div>
                    <label htmlFor="deletedBlobRetentionDays" className={labelClass}>Deleted blob retention (days)</label>
                    <input
                      id="deletedBlobRetentionDays"
                      name="deletedBlobRetentionDays"
                      type="number"
                      min={1}
                      value={
                        Number.isFinite(config.storage.deletedBlobRetentionDays as number)
                          ? config.storage.deletedBlobRetentionDays
                          : config.storage.retentionDays
                      }
                      onChange={(e) =>
                        handleConfigChange(
                          'storage',
                          'deletedBlobRetentionDays',
                          parseNumberInput(
                            e.target.value,
                            config.storage.deletedBlobRetentionDays ?? config.storage.retentionDays
                          )
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Days deleted file contents are kept before they can be purged.</p>
                  </div>
                  <div>
                    <label htmlFor="deletedFileRetentionDays" className={labelClass}>Deleted file metadata retention (days)</label>
                    <input
                      id="deletedFileRetentionDays"
                      name="deletedFileRetentionDays"
                      type="number"
                      min={1}
                      value={
                        Number.isFinite(config.storage.deletedFileRetentionDays as number)
                          ? config.storage.deletedFileRetentionDays
                          : config.storage.retentionDays
                      }
                      onChange={(e) =>
                        handleConfigChange(
                          'storage',
                          'deletedFileRetentionDays',
                          parseNumberInput(
                            e.target.value,
                            config.storage.deletedFileRetentionDays ?? config.storage.retentionDays
                          )
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Days deleted file records are kept before they can be purged.</p>
                  </div>
                  <div>
                    <label htmlFor="zipRetentionHours" className={labelClass}>ZIP export retention (hours)</label>
                    <input
                      id="zipRetentionHours"
                      name="zipRetentionHours"
                      type="number"
                      min={1}
                      value={Number.isFinite(config.storage.zipRetentionHours as number) ? config.storage.zipRetentionHours : 72}
                      onChange={(e) =>
                        handleConfigChange(
                          'storage',
                          'zipRetentionHours',
                          parseNumberInput(e.target.value, config.storage.zipRetentionHours ?? 72)
                        )
                      }
                      className={inputClass}
                    />
                    <p className={helpClass}>Hours saved for ZIP export retention.</p>
                  </div>
                </div>
              </section>

              <section className="space-y-3">
                <h4 className={sectionTitleClass}>Compression</h4>
                <div className="flex items-start space-x-3">
                  <input
                    type="checkbox"
                    id="compressionEnabled"
                    checked={config.storage.compressionEnabled}
                    onChange={(e) => handleConfigChange('storage', 'compressionEnabled', e.target.checked)}
                    className={checkClass}
                  />
                  <div>
                    <label htmlFor="compressionEnabled" className={checkLabelClass}>
                      Enable File Compression
                    </label>
                    <p className={helpClass}>Saved compression preference for stored files.</p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'branding' && <BrandingSettingsTab />}
          {activeTab === 'grading' && <InstitutionGradingPolicyTab />}
          {activeTab === 'academic' && <AcademicSettingsTab />}
          {activeTab === 'operations' && (
            <div className="space-y-8">
              <OpsDashboardPanel />
              {showFileRecovery && (
                <div className="border-t border-ms-line px-6 pb-6 pt-6">
                  <AdminRecoveryCenter />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      <ConfirmDialog
        open={confirmMaintenance}
        title="Turn on maintenance mode?"
        message="People who are not institution admins will not be able to sign in, and registration will be unavailable. This takes effect after you click Save Changes."
        confirmLabel="Enable maintenance"
        cancelLabel="Keep site open"
        destructive
        onCancel={() => setConfirmMaintenance(false)}
        onConfirm={() => {
          handleConfigChange('general', 'maintenanceMode', true);
          setConfirmMaintenance(false);
        }}
      />
    </MobileAppShell>
  );
}
