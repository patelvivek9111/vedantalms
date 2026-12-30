import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { helpError } from '../help/helpApi';
import { helpUi } from '../help/helpUi';
import { PLANS, platformApi, PLATFORM_KEY, suggestCode, timezones, TYPES, type Enquiry } from './platformApi';
import { PlatformShell } from './PlatformShell';

type Fields = {
  name: string;
  code: string;
  institutionMode: string;
  timezone: string;
  planCode: string;
  host: string;
  adminEmail: string;
  adminFirstName: string;
  adminLastName: string;
  adminPassword: string;
};
type Errors = Partial<Record<keyof Fields | 'form', string>>;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function check(f: Fields, invite: boolean): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = 'Enter the name of the school or college.';
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(f.code)) e.code = 'Use 2 to 32 letters or numbers, with no spaces.';
  if (f.adminEmail.trim() ? !EMAIL.test(f.adminEmail.trim()) : !invite) e.adminEmail = 'Enter the admin’s email address.';
  if (!invite) {
    if (!f.adminFirstName.trim()) e.adminFirstName = 'Enter a first name.';
    if (!f.adminLastName.trim()) e.adminLastName = 'Enter a last name.';
    if (f.adminPassword.length < 8 || !/[a-z]/i.test(f.adminPassword) || !/\d/.test(f.adminPassword)) e.adminPassword = 'Use at least 8 characters, with a letter and a number.';
  }
  return e;
}

export function NewInstitution() {
  const enquiry = (useLocation().state as { enquiry?: Enquiry } | null)?.enquiry;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [f, setF] = useState<Fields>({
    name: enquiry?.organization ?? '',
    code: suggestCode(enquiry?.organization ?? ''),
    institutionMode: 'school',
    timezone: 'Asia/Kolkata',
    planCode: 'standard',
    host: '',
    adminEmail: enquiry?.email ?? '',
    adminFirstName: '',
    adminLastName: '',
    adminPassword: '',
  });
  const [ownCode, setOwnCode] = useState(false);
  const [invite, setInvite] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<Fields>) => {
    setF({ ...f, ...patch });
    setErrors({});
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = check(f, invite);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const made = await platformApi.create({
        name: f.name.trim(),
        code: f.code,
        institutionMode: f.institutionMode,
        timezone: f.timezone,
        planCode: f.planCode,
        ...(f.host.trim() && { host: f.host.trim() }),
        ...(f.adminEmail.trim() && { adminEmail: f.adminEmail.trim() }),
        ...(!invite && { adminFirstName: f.adminFirstName.trim(), adminLastName: f.adminLastName.trim(), adminPassword: f.adminPassword }),
        ...(enquiry && { leadId: enquiry.id }),
      });
      void queryClient.invalidateQueries({ queryKey: PLATFORM_KEY });
      navigate(`/admin/institutions/${made.account._id}`, { replace: true, state: { made: true, invite: made.invite } });
    } catch (err) {
      setErrors({ form: helpError(err, 'We could not create it. Nothing was saved, so please try again.') });
      setBusy(false);
    }
  };

  const text = (key: keyof Fields, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div>
      <label htmlFor={key} className={ms.label}>
        {label}
      </label>
      {hint && (
        <p id={`${key}-hint`} className={ms.small}>
          {hint}
        </p>
      )}
      <input
        id={key}
        value={f[key]}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={[errors[key] && `${key}-error`, hint && `${key}-hint`].filter(Boolean).join(' ') || undefined}
        onChange={(e) => set({ [key]: e.target.value })}
        className={helpUi.field}
        {...props}
      />
      {errors[key] && (
        <p id={`${key}-error`} className={`${helpUi.error} mt-1.5`}>
          {errors[key]}
        </p>
      )}
    </div>
  );
  const pick = (key: keyof Fields, label: string, options: readonly { id: string; label: string }[]) => (
    <div>
      <label htmlFor={key} className={ms.label}>
        {label}
      </label>
      <select id={key} value={f[key]} onChange={(e) => set({ [key]: e.target.value })} className={helpUi.field}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
  const how = 'mt-1 h-[18px] w-[18px] shrink-0 accent-[rgb(var(--ms-accent))]';

  return (
    <PlatformShell title="Add a school or college" back="/admin/institutions">
      <div className="max-w-[720px]">
        <Link to="/admin/institutions" className={`${helpUi.link} hidden text-[16px] lg:inline`}>
          Institutions
        </Link>
        <h1 className={`${helpUi.h1} lg:mt-3`}>Add a school or college</h1>
        {enquiry && (
          <p className={`${ms.body} mt-2`}>
            From {enquiry.name}’s enquiry. It closes when you create this.
          </p>
        )}
        <form onSubmit={submit} noValidate className="mt-8 space-y-6">
          {text('name', 'Name', { maxLength: 200, onChange: (e) => set({ name: e.target.value, ...(!ownCode && { code: suggestCode(e.target.value) }) }) })}
          <div className="grid gap-6 sm:grid-cols-2">
            {pick('institutionMode', 'Type', TYPES)}
            {text('code', 'Short code', {
              maxLength: 32,
              autoCapitalize: 'characters',
              onChange: (e) => {
                setOwnCode(e.target.value !== '');
                set({ code: e.target.value.toUpperCase().replace(/\s/g, '') });
              },
            })}
          </div>
          <p className={`${ms.small} !mt-2`}>The code is part of their sign-in link and cannot be changed later.</p>

          <fieldset className="border-t border-ms-line pt-6">
            <legend className="float-left mb-4 w-full text-[21px] font-semibold">First admin</legend>
            <div className="clear-both space-y-6">
              <p className={`${ms.body}`}>This person sets up the school and adds everyone else.</p>
              <div className="space-y-3 text-[16px]">
                <label className="flex cursor-pointer gap-3">
                  <input type="radio" name="how" className={how} checked={invite} onChange={() => setInvite(true)} />
                  <span>Send them a link to choose their own password</span>
                </label>
                <label className="flex cursor-pointer gap-3">
                  <input type="radio" name="how" className={how} checked={!invite} onChange={() => setInvite(false)} />
                  <span>Set a password for them now</span>
                </label>
              </div>
              {text('adminEmail', 'Admin’s email', { type: 'email', autoComplete: 'off' }, invite ? 'You can leave this empty and invite someone later.' : undefined)}
              {!invite && (
                <>
                  <div className="grid gap-6 sm:grid-cols-2">
                    {text('adminFirstName', 'First name', { maxLength: 50, autoComplete: 'off' })}
                    {text('adminLastName', 'Last name', { maxLength: 50, autoComplete: 'off' })}
                  </div>
                  {text('adminPassword', 'Password', { type: 'password', autoComplete: 'new-password' }, 'At least 8 characters, with a letter and a number.')}
                </>
              )}
            </div>
          </fieldset>

          <details className="border-t border-ms-line pt-5">
            <summary className="cursor-pointer text-[17px] font-semibold">Plan, time zone and web address</summary>
            <div className="mt-5 space-y-6">
              <div className="grid gap-6 sm:grid-cols-2">
                {pick('planCode', 'Plan', PLANS)}
                {pick('timezone', 'Time zone', timezones().map((t) => ({ id: t, label: t.replace(/_/g, ' ') })))}
              </div>
              {text('host', 'Their own web address', { placeholder: 'learn.example.edu', autoComplete: 'off' }, 'Only if they have one that already points to MySl8te. Most schools leave this empty.')}
            </div>
          </details>

          {errors.form && (
            <p role="alert" className={helpUi.error}>
              {errors.form}
            </p>
          )}
          <button type="submit" disabled={busy} className={ms.btnPrimary}>
            {busy ? 'Creating…' : f.institutionMode === 'college' ? 'Create college' : 'Create school'}
          </button>
        </form>
      </div>
    </PlatformShell>
  );
}
