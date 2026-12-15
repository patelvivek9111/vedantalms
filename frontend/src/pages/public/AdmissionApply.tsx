import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { API_URL } from '../../config';
import { DOCUMENT_LABELS } from '../registrar/admissionsApi';

type FormInfo = { schoolName: string; cycleName: string; intro: string; classes: string[]; requiredDocuments: string[] };

const input =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20';
const label = 'block text-sm font-medium text-slate-700';

const EMPTY = { firstName: '', lastName: '', dateOfBirth: '', gender: 'undisclosed', classLevel: '', previousSchool: '', parentName: '', relationship: 'mother', phone: '', email: '', message: '', website: '' };

/** Public online admission form, opened from the link a school shares. No sign-in. */
export function AdmissionApply() {
  const { token = '' } = useParams();
  const [info, setInfo] = useState<FormInfo | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable' | 'sending' | 'done'>('loading');
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => {
    axios
      .get(`${API_URL}/api/public/admissions/${encodeURIComponent(token)}`)
      .then((res) => {
        setInfo(res.data.data);
        setState('ready');
      })
      .catch(() => setState('unavailable'));
  }, [token]);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setState('sending');
    try {
      const res = await axios.post(`${API_URL}/api/public/admissions/${encodeURIComponent(token)}`, {
        classLevel: form.classLevel,
        applicant: { firstName: form.firstName, lastName: form.lastName, dateOfBirth: form.dateOfBirth || null, gender: form.gender, previousSchool: form.previousSchool },
        guardian: { name: form.parentName, relationship: form.relationship, phone: form.phone, email: form.email },
        message: form.message,
        website: form.website,
      });
      setReference(res.data.data.applicationNumber);
      setState('done');
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message || 'Could not send the application. Please try again.');
      setState('ready');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {state === 'loading' && <p className="text-sm text-slate-500">Loading…</p>}
        {state === 'unavailable' && (
          <div>
            <h1 className="text-xl font-semibold text-slate-900">This application form is not open</h1>
            <p className="mt-2 text-sm text-slate-600">The link may have expired or admissions may be closed. Please contact the school office.</p>
          </div>
        )}
        {state === 'done' && (
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Application received</h1>
            <p className="mt-2 text-sm text-slate-700">
              Your application number is <strong>{reference}</strong>. Please keep it for your records. The school office will contact you
              about the next steps.
            </p>
            {info && info.requiredDocuments.length > 0 && (
              <p className="mt-3 text-sm text-slate-700">
                Please keep these ready: {info.requiredDocuments.map((d) => DOCUMENT_LABELS[d] || d).join(', ')}.
              </p>
            )}
          </div>
        )}
        {info && (state === 'ready' || state === 'sending') && (
          <form onSubmit={submit} className="space-y-5" aria-label="Application form">
            <header>
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">{info.schoolName}</p>
              <h1 className="mt-1 text-2xl font-semibold text-slate-900">Admission application {info.cycleName}</h1>
              {info.intro && <p className="mt-2 whitespace-pre-line text-sm text-slate-600">{info.intro}</p>}
            </header>
            {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}

            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold text-slate-800">Child</legend>
              <label className={label}>
                First name
                <input className={input} required value={form.firstName} onChange={set('firstName')} />
              </label>
              <label className={label}>
                Last name
                <input className={input} value={form.lastName} onChange={set('lastName')} />
              </label>
              <label className={label}>
                Date of birth
                <input className={input} type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} />
              </label>
              <label className={label}>
                Gender
                <select className={input} value={form.gender} onChange={set('gender')}>
                  <option value="undisclosed">Prefer not to say</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className={label}>
                Class applying for
                {info.classes.length ? (
                  <select className={input} required value={form.classLevel} onChange={set('classLevel')}>
                    <option value="">Choose a class</option>
                    {info.classes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input className={input} required value={form.classLevel} onChange={set('classLevel')} />
                )}
              </label>
              <label className={label}>
                Current or previous school
                <input className={input} value={form.previousSchool} onChange={set('previousSchool')} />
              </label>
            </fieldset>

            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold text-slate-800">Parent or guardian</legend>
              <label className={label}>
                Name
                <input className={input} required value={form.parentName} onChange={set('parentName')} />
              </label>
              <label className={label}>
                Relationship
                <select className={input} value={form.relationship} onChange={set('relationship')}>
                  <option value="mother">Mother</option>
                  <option value="father">Father</option>
                  <option value="guardian">Guardian</option>
                  <option value="grandparent">Grandparent</option>
                  <option value="relative">Relative</option>
                </select>
              </label>
              <label className={label}>
                Mobile number
                <input className={input} required type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} />
              </label>
              <label className={label}>
                Email
                <input className={input} type="email" value={form.email} onChange={set('email')} />
              </label>
              <label className={`${label} sm:col-span-2`}>
                Anything the school should know
                <textarea className={input} rows={3} maxLength={1500} value={form.message} onChange={set('message')} />
              </label>
            </fieldset>

            {/* Honeypot for bots: hidden from people and screen readers. */}
            <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
              </label>
            </div>

            <p className="text-xs text-slate-500">
              The school uses these details only to process this admission. You can ask the school office to correct or delete them.
            </p>
            <button
              type="submit"
              disabled={state === 'sending'}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {state === 'sending' ? 'Sending…' : 'Send application'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default AdmissionApply;
