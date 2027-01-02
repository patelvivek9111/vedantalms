import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import api, { updateUserPreferences } from '../../services/api';
import { ms } from '../../styles/ms';
import { passwordPolicyHint } from '../../utils/passwordPolicy';
import { AppSettings } from './AppSettings';
import { dangerButton, ErrorNote, errorText, SectionHeading, SettingRow } from './accountUi';

const THEMES = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
] as const;

const PASSWORD_FIELDS = [
  { id: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { id: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { id: 'confirmPassword', label: 'New password again', autoComplete: 'new-password' },
] as const;

const NO_PASSWORDS = { currentPassword: '', newPassword: '', confirmPassword: '' };

function Appearance() {
  const { theme, setTheme } = useTheme();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const choose = async (next: 'light' | 'dark') => {
    setTheme(next);
    setSaved(false);
    setError('');
    try {
      await updateUserPreferences({ theme: next });
      setSaved(true);
    } catch {
      setError("This changed here, but wasn't saved to your account. Try again.");
    }
  };

  return (
    <div>
      <SettingRow title="Appearance" detail={<span aria-live="polite">{saved ? 'Saved.' : 'Choose how the app looks.'}</span>}>
        <div role="group" aria-label="Appearance" className="flex gap-1 rounded-lg border border-ms-line p-1">
          {THEMES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={theme === id}
              onClick={() => void choose(id)}
              className={`flex items-center gap-2 rounded-md px-4 py-2.5 text-[16px] leading-none transition-colors ${
                theme === id ? 'bg-ms-accent font-semibold text-ms-on-accent' : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </SettingRow>
      {error && (
        <div className="px-5 pb-5 sm:px-6">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </div>
  );
}

/** Both changes end every session, this one included, so they finish at the sign-in page. */
function SignInSecurity() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'password' | 'sessions' | null>(null);
  const [passwords, setPasswords] = useState(NO_PASSWORDS);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const show = (panel: typeof open) => {
    setOpen(panel);
    setPasswords(NO_PASSWORDS);
    setVisible(false);
    setError('');
  };

  const run = async (request: () => Promise<unknown>, done: string, problem: string) => {
    setBusy(true);
    setError('');
    try {
      await request();
    } catch (failure) {
      setError(errorText(failure, problem));
      setBusy(false);
      return;
    }
    toast.success(done);
    await logout();
    navigate('/login');
  };

  const changePassword = (event: React.FormEvent) => {
    event.preventDefault();
    if (Object.values(passwords).some((value) => !value)) {
      setError('Fill in all three boxes.');
    } else if (passwords.newPassword !== passwords.confirmPassword) {
      setError("The two new passwords don't match.");
    } else {
      void run(
        () => api.put('/users/me/password', passwords),
        'Password changed. Sign in with your new password.',
        "Your password wasn't changed. Check your connection, then try again."
      );
    }
  };

  return (
    <>
      <div>
        <SettingRow title="Password" detail="Changing it signs you out on every device, so you'll sign in again with the new one.">
          {open !== 'password' && (
            <button type="button" onClick={() => show('password')} disabled={busy} className={ms.btnSecondary}>
              Change password
            </button>
          )}
        </SettingRow>
        {open === 'password' && (
          <form onSubmit={changePassword} noValidate className="space-y-4 px-5 pb-6 sm:px-6">
            {PASSWORD_FIELDS.map((field, index) => (
              <div key={field.id} className="max-w-[420px]">
                <label htmlFor={field.id} className={ms.label}>
                  {field.label}
                </label>
                <input
                  id={field.id}
                  type={visible ? 'text' : 'password'}
                  autoComplete={field.autoComplete}
                  autoFocus={index === 0}
                  aria-describedby={field.id === 'newPassword' ? 'new-password-hint' : undefined}
                  className={ms.input}
                  value={passwords[field.id]}
                  onChange={(event) => setPasswords({ ...passwords, [field.id]: event.target.value })}
                />
                {field.id === 'newPassword' && (
                  <p id="new-password-hint" className="mt-1.5 text-[15px] text-ms-muted">
                    {passwordPolicyHint()}
                  </p>
                )}
              </div>
            ))}
            <label className="flex w-fit cursor-pointer items-center gap-2.5 text-[16px]">
              <input
                type="checkbox"
                checked={visible}
                onChange={(event) => setVisible(event.target.checked)}
                className="h-[18px] w-[18px] accent-ms-accent"
              />
              Show passwords
            </label>
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex flex-wrap gap-3 pt-1">
              <button type="submit" disabled={busy} className={ms.btnPrimary}>
                {busy ? 'Changing…' : 'Change password'}
              </button>
              <button type="button" onClick={() => show(null)} disabled={busy} className={ms.btnSecondary}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      <div>
        <SettingRow
          title="Sign out everywhere"
          detail={
            open === 'sessions'
              ? 'This signs you out on every phone and computer, including this one.'
              : "Use this if you left your account open on a computer that isn't yours."
          }
        >
          {open === 'sessions' ? (
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => show(null)} disabled={busy} className={ms.btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() => api.post('/auth/logout-all'), 'You are signed out on every device.', "That didn't work. Try again.")
                }
                className={dangerButton}
              >
                {busy ? 'Signing out…' : 'Yes, sign out'}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => show('sessions')} disabled={busy} className={ms.btnSecondary}>
              Sign out everywhere
            </button>
          )}
        </SettingRow>
        {open === 'sessions' && error && (
          <div className="px-5 pb-5 sm:px-6">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </div>
    </>
  );
}

export function SettingsSection() {
  const { user } = useAuth();
  // A teacher looking through Student View must not change the test student's sign-in.
  const ownAccount = !user?.studentView && !user?.isTestStudent;

  return (
    <section>
      <SectionHeading title="Settings">{ownAccount ? 'How the app looks, and how you sign in.' : 'How the app looks.'}</SectionHeading>
      <div className={`${ms.sheet} divide-y divide-ms-line`}>
        <Appearance />
        {ownAccount && <SignInSecurity />}
        {ownAccount && <AppSettings />}
      </div>
    </section>
  );
}
