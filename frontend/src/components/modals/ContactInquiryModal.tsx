import React, { useCallback, useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';
import { API_URL } from '../../config';
import { ms } from '../../styles/ms';

export type ContactInquiryModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const inquiryEndpoint = `${(API_URL || '').replace(/\/$/, '')}/api/contact/inquiry`;
const CONTACT_FETCH_TIMEOUT_MS = 40_000;
const CONTACT_ERROR_FALLBACK =
  'Something went wrong — please try again or email us directly at info@mysl8te.com';

export function ContactInquiryModal({ open, onOpenChange }: ContactInquiryModalProps) {
  const titleId = useId();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [userCount, setUserCount] = useState('');
  const [extra, setExtra] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const reset = useCallback(() => {
    setName('');
    setEmail('');
    setOrganization('');
    setJobTitle('');
    setUserCount('');
    setExtra('');
    setError(null);
    setSent(false);
    setSubmitting(false);
  }, []);

  useEffect(() => {
    if (!open) {
      reset();
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange, reset]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), CONTACT_FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(inquiryEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          organization: organization.trim(),
          jobTitle: jobTitle.trim(),
          userCount: userCount.trim(),
          extra: extra.trim(),
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        ok?: boolean;
        mailSent?: boolean;
      };
      // Soft 200 with mailSent:false means the lead was saved but SMTP did not deliver.
      if (!res.ok || data.mailSent === false || data.ok === false) {
        setError(data.message || CONTACT_ERROR_FALLBACK);
        return;
      }
      setSent(true);
    } catch (err) {
      const aborted =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      setError(
        aborted
          ? CONTACT_ERROR_FALLBACK
          : 'Could not reach the server. Check your connection and try again, or email info@mysl8te.com.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center p-4 sm:items-center"
      role="presentation"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onOpenChange(false);
      }}
    >
      <div
        className="absolute inset-0 bg-ms-field-deep/70"
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-[1] max-h-[min(92vh,720px)] w-full max-w-lg overflow-y-auto rounded-lg bg-ms-page p-6 text-ms-ink sm:p-8"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="ms-display text-[34px]">
              Contact us
            </h2>
            <p className="mt-2 text-[16px] text-ms-muted">
              Tell us about your organization and how we can help.
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-2 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {sent ? (
          <div className="mt-8 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-5 text-[16px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-100">
            <p className="font-medium">Thank you — your message was sent.</p>
            <p className="mt-2 text-emerald-800/90 dark:text-emerald-200/90">We will get back to you as soon as we can.</p>
            <button
              type="button"
              className={`${ms.btnPrimary} mt-5`}
              onClick={() => onOpenChange(false)}
            >
              Close
            </button>
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="contact-name" className={ms.label}>
                Full name
              </label>
              <input
                id="contact-name"
                name="name"
                className={ms.input}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={120}
              />
            </div>
            <div>
              <label htmlFor="contact-email" className={ms.label}>
                Work email
              </label>
              <input
                id="contact-email"
                name="email"
                type="email"
                className={ms.input}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={254}
              />
            </div>
            <div>
              <label htmlFor="contact-title" className={ms.label}>
                Your job title
              </label>
              <input
                id="contact-title"
                name="jobTitle"
                className={ms.input}
                autoComplete="organization-title"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                required
                maxLength={120}
              />
            </div>
            <div>
              <label htmlFor="contact-org" className={ms.label}>
                School / College name
              </label>
              <input
                id="contact-org"
                name="organization"
                className={ms.input}
                autoComplete="organization"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                required
                maxLength={200}
              />
            </div>
            <div>
              <label htmlFor="contact-users" className={ms.label}>
                How many users are you looking to serve?
              </label>
              <input
                id="contact-users"
                name="userCount"
                className={ms.input}
                placeholder="e.g. 50 students, 200 staff, 10–25 classrooms"
                value={userCount}
                onChange={(e) => setUserCount(e.target.value)}
                required
                maxLength={80}
              />
            </div>
            <div>
              <label htmlFor="contact-extra" className={ms.label}>
                Anything else we should know?
              </label>
              <textarea
                id="contact-extra"
                name="extra"
                className={`${ms.input} min-h-[100px] resize-y`}
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                maxLength={5000}
                rows={4}
              />
            </div>

            {error ? (
              <p className="rounded-md bg-red-50 px-3 py-2 text-[16px] text-red-800 dark:bg-red-950/50 dark:text-red-200" role="alert">
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={ms.btnSecondary}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={ms.btnPrimary}
              >
                {submitting ? 'Sending…' : 'Send'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
