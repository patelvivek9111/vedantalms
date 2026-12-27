import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import api, { updateUserProfile, uploadProfilePicture } from '../../services/api';
import PersonAvatar from '../inbox/PersonAvatar';
import { ms } from '../../styles/ms';
import { roleLabel } from '../../utils/roles';
import { ErrorNote, errorText, SectionHeading } from './accountUi';

const BIO_MAX = 500;

export function ProfileSection() {
  const { user, setUser } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<{ firstName: string; lastName: string; bio: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  // The office may have changed the record since this person signed in.
  useEffect(() => {
    let cancelled = false;
    api
      .get('/auth/me')
      .then(({ data }) => {
        const latest = data?.user;
        if (cancelled || !latest) return;
        setUser((current) =>
          current && {
            ...current,
            firstName: latest.firstName,
            lastName: latest.lastName,
            email: latest.email,
            bio: latest.bio || '',
            profilePicture: latest.profilePicture || '',
            admissionNumber: latest.admissionNumber || undefined,
          }
        );
      })
      .catch(() => {
        // The details from sign-in are still shown.
      });
    return () => {
      cancelled = true;
    };
  }, [setUser]);

  if (!user) return null;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const next = { firstName: form.firstName.trim(), lastName: form.lastName.trim(), bio: form.bio.trim() };
    if (!next.firstName || !next.lastName) {
      setError('Add your first and last name.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await updateUserProfile(next);
      setUser((current) => current && { ...current, ...next });
      setForm(null);
    } catch (problem) {
      setError(errorText(problem, "Your profile wasn't saved. Check your connection, then try again."));
    } finally {
      setSaving(false);
    }
  };

  const changePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const { data } = await uploadProfilePicture(file);
      setUser((current) => current && { ...current, profilePicture: data?.user?.profilePicture || '' });
    } catch (problem) {
      setError(errorText(problem, "That photo didn't upload. Try again, or choose another one."));
    } finally {
      setUploading(false);
    }
  };

  const facts: [string, React.ReactNode][] = [
    ['Name', `${user.firstName} ${user.lastName}`],
    ['Email', user.email],
    ['Role', roleLabel(user.role)],
  ];
  if (user.role === 'student') {
    facts.push(['Student ID', user.admissionNumber || <span className="text-ms-muted">The school office hasn't linked your record yet</span>]);
  }
  facts.push(['Bio', user.bio || <span className="text-ms-muted">Not added yet</span>]);

  return (
    <section>
      <SectionHeading title="Profile">How you appear to other people at your school.</SectionHeading>

      <div className={ms.sheet}>
        <div className="flex flex-wrap items-center gap-5 border-b border-ms-line bg-ms-sunk px-5 py-6 sm:px-6">
          <PersonAvatar person={user} className="h-24 w-24 !text-[32px]" />
          <div className="min-w-[180px] flex-1">
            <p className="ms-display break-words text-[28px]">
              {user.firstName} {user.lastName}
            </p>
            <p className="mt-1.5 text-[16px] text-ms-muted">{roleLabel(user.role)}</p>
          </div>
          <input ref={fileRef} type="file" accept="image/*" aria-label="Profile photo" className="hidden" onChange={changePhoto} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className={`${ms.btnSecondary} !bg-ms-page disabled:opacity-60`}
          >
            {uploading ? 'Uploading…' : user.profilePicture ? 'Change photo' : 'Add photo'}
          </button>
        </div>

        {form ? (
          <form onSubmit={save} noValidate className="space-y-5 px-5 py-6 sm:px-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="firstName" className={ms.label}>
                  First name
                </label>
                <input
                  id="firstName"
                  autoComplete="given-name"
                  autoFocus
                  className={ms.input}
                  value={form.firstName}
                  onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                />
              </div>
              <div>
                <label htmlFor="lastName" className={ms.label}>
                  Last name
                </label>
                <input
                  id="lastName"
                  autoComplete="family-name"
                  className={ms.input}
                  value={form.lastName}
                  onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between gap-4">
                <label htmlFor="bio" className={ms.label}>
                  Bio
                </label>
                <span className="text-[15px] tabular-nums text-ms-muted">
                  {form.bio.length} of {BIO_MAX}
                </span>
              </div>
              <textarea
                id="bio"
                rows={4}
                maxLength={BIO_MAX}
                placeholder="A line or two about you"
                className={`${ms.input} resize-y`}
                value={form.bio}
                onChange={(event) => setForm({ ...form, bio: event.target.value })}
              />
            </div>
            <p className="text-[15px] text-ms-muted">Your email is {user.email}. Only the school can change it.</p>
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setForm(null);
                  setError('');
                }}
                className={ms.btnSecondary}
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className={ms.btnPrimary}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <dl className="divide-y divide-ms-line">
              {facts.map(([label, value]) => (
                <div key={label} className="gap-6 px-5 py-4 text-[16px] leading-snug sm:grid sm:grid-cols-[160px_minmax(0,1fr)] sm:px-6">
                  <dt className="text-ms-muted">{label}</dt>
                  <dd className="mt-0.5 whitespace-pre-line break-words sm:mt-0">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center gap-4 border-t border-ms-line px-5 py-5 sm:px-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setForm({ firstName: user.firstName, lastName: user.lastName, bio: user.bio || '' });
                }}
                className={ms.btnPrimary}
              >
                Edit profile
              </button>
              {error && <ErrorNote>{error}</ErrorNote>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
