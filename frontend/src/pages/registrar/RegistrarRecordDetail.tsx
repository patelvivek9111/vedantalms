import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { FeesCollect } from '../fees/FeesCollect';
import { ru } from './registrarUi';
import {
  CONSENT_METHODS,
  CONSENT_PURPOSES,
  Guardian,
  GuardianLink,
  RELATIONSHIPS,
  STATUS_LABELS,
  StudentDetail,
  StudentRecord,
  StudentStatus,
  errorMessage,
  fullName,
  sisPeople,
} from './sisPeopleApi';
import { APAAR_LABEL, ApaarStatus } from './govtApi';
import { StudentHistory, StudentPapers, StudentPhoto, StudentSiblings } from './StudentExtras';
import { StudentAccountPicker, type AccountMatch } from './OfficePickers';
import { ClassGroupFields } from './ClassGroupFields';
import { StudentCollegeCard } from './StudentCollegeCard';
import { CollegeResultsTab, StudentAttendanceTab, StudentCertificates, StudentJourney, StudentOverview, StudentResultsTab, StudentTab, TABS } from './StudentTabs';

const dateInput = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Draft = {
  firstName: string;
  middleName: string;
  lastName: string;
  nameRegional: string;
  dateOfBirth: string;
  gender: string;
  socialCategory: string;
  bloodGroup: string;
  status: StudentStatus;
  admissionDate: string;
  classLevel: string;
  section: string;
  rollNumber: string;
  house: string;
  previousSchool: string;
  apaarId: string;
  pen: string;
  aadhaar: string;
  boardRegistrationNumber: string;
  phone: string;
  email: string;
  line1: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  allergies: string;
  conditions: string;
  emergencyNotes: string;
  motherTongue: string;
  religion: string;
  medium: string;
  nationality: string;
  minority: string;
  bpl: string;
  aay: string;
  cwsn: string;
  disabilityType: string;
  boardSubjects: string;
};

const yesNo = (b?: boolean) => (b ? 'yes' : 'no');

function toDraft(s: StudentRecord): Draft {
  return {
    firstName: s.firstName || '',
    middleName: s.middleName || '',
    lastName: s.lastName || '',
    nameRegional: s.nameRegional || '',
    dateOfBirth: dateInput(s.dateOfBirth),
    gender: s.gender || 'undisclosed',
    socialCategory: s.socialCategory || 'undisclosed',
    bloodGroup: s.bloodGroup || '',
    status: s.status,
    admissionDate: dateInput(s.admissionDate),
    classLevel: s.classLevel || '',
    section: s.section || '',
    rollNumber: s.rollNumber || '',
    house: s.house || '',
    previousSchool: s.previousSchool || '',
    apaarId: s.ids?.apaarId || '',
    pen: s.ids?.pen || '',
    aadhaar: '',
    boardRegistrationNumber: s.ids?.boardRegistrationNumber || '',
    phone: s.contact?.phone || '',
    email: s.contact?.email || '',
    line1: s.address?.line1 || '',
    city: s.address?.city || '',
    district: s.address?.district || '',
    state: s.address?.state || '',
    pincode: s.address?.pincode || '',
    allergies: s.medical?.allergies || '',
    conditions: s.medical?.conditions || '',
    emergencyNotes: s.medical?.emergencyNotes || '',
    motherTongue: s.govt?.motherTongue || '',
    religion: s.govt?.religion || '',
    medium: s.govt?.medium || '',
    nationality: s.govt?.nationality || 'Indian',
    minority: yesNo(s.govt?.minority),
    bpl: yesNo(s.govt?.bpl),
    aay: yesNo(s.govt?.aay),
    cwsn: yesNo(s.govt?.cwsn),
    disabilityType: s.govt?.disabilityType || '',
    boardSubjects: (s.govt?.boardSubjects || []).map((x) => `${x.code} ${x.name}`.trim()).join('\n'),
  };
}

function fromDraft(d: Draft) {
  const ids: Record<string, string> = { apaarId: d.apaarId, pen: d.pen, boardRegistrationNumber: d.boardRegistrationNumber };
  if (d.aadhaar.trim()) ids.aadhaar = d.aadhaar;
  return {
    firstName: d.firstName,
    middleName: d.middleName,
    lastName: d.lastName,
    nameRegional: d.nameRegional,
    dateOfBirth: d.dateOfBirth || null,
    gender: d.gender,
    socialCategory: d.socialCategory,
    bloodGroup: d.bloodGroup,
    status: d.status,
    admissionDate: d.admissionDate || null,
    classLevel: d.classLevel,
    section: d.section,
    rollNumber: d.rollNumber,
    house: d.house,
    previousSchool: d.previousSchool,
    ids,
    contact: { phone: d.phone, email: d.email },
    address: { line1: d.line1, city: d.city, district: d.district, state: d.state, pincode: d.pincode },
    medical: { allergies: d.allergies, conditions: d.conditions, emergencyNotes: d.emergencyNotes },
    govt: {
      motherTongue: d.motherTongue,
      religion: d.religion,
      medium: d.medium,
      nationality: d.nationality,
      minority: d.minority === 'yes',
      bpl: d.bpl === 'yes',
      aay: d.aay === 'yes',
      cwsn: d.cwsn === 'yes',
      disabilityType: d.cwsn === 'yes' ? d.disabilityType : '',
      boardSubjects: d.boardSubjects
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const [code, ...rest] = l.split(/\s+/);
          return { code, name: rest.join(' ') };
        }),
    },
  };
}

const NEW_GUARDIAN = { firstName: '', lastName: '', phone: '', email: '', relationship: 'mother', isPrimary: false };
const NEW_CONSENT = { purpose: 'data_processing', decision: 'granted', method: 'paper_form', guardianId: '', note: '' };

/**
 * The student's own sign-in. Linking it makes the admission number their student ID everywhere,
 * and lets them see their library, results and other Office records when they log in.
 */
function StudentLoginCard({ detail, recordId, onChanged }: { detail: StudentDetail; recordId: string; onChanged: () => void }) {
  const login = detail.login;
  const [mode, setMode] = useState<'idle' | 'new' | 'link'>('idle');
  const [email, setEmail] = useState(detail.student.contact?.email || '');
  const [notifyEmail, setNotifyEmail] = useState(
    login?.personalEmail && login.personalEmail !== login.email ? login.personalEmail : ''
  );
  const [pick, setPick] = useState<AccountMatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ message: string; inviteUrl?: string | null; emailed?: boolean } | null>(null);

  const act = async (fn: () => Promise<{ message: string; inviteUrl?: string | null; emailed?: boolean }>) => {
    setBusy(true);
    setError('');
    try {
      setResult(await fn());
      setMode('idle');
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={ru.card} aria-labelledby="student-login">
      <div className={ru.cardHead}>
        <h3 id="student-login" className={ru.cardTitle}>
          Student login
        </h3>
        <span className={login ? ru.pillOk : ru.pillWarn}>{login ? 'Linked' : 'No login yet'}</span>
      </div>
      {error && <p className={`${ru.alertError} mb-2`}>{error}</p>}
      {result && (
        <div className={`${ru.alertOk} mb-2`}>
          {result.message}
          {result.inviteUrl && (
            <p className="mt-1 break-all text-xs">
              Link: <code>{result.inviteUrl}</code>
            </p>
          )}
        </div>
      )}
      {login ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {`${login.firstName || ''} ${login.lastName || ''}`.trim()} · {login.email}
              {login.pendingPasswordSetup ? ' · has not set a password yet' : ''}
            </span>
            <button
              type="button"
              className={ru.btnGhost}
              disabled={busy}
              onClick={() => void act(async () => (await sisPeople.update(recordId, { userId: null }), { message: 'Login unlinked. The login itself was not deleted.' }))}
            >
              Unlink
            </button>
          </div>
          {login.pendingPasswordSetup && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  const r = (await sisPeople.resendPasswordLink(recordId, notifyEmail)).data;
                  const to = r.notifyEmail || notifyEmail;
                  return {
                    message: r.emailed
                      ? `Sent to ${to}. They set a password, then sign in as ${r.email}.`
                      : `Copy this link and send it to ${to}. They set a password, then sign in as ${r.email}.`,
                    inviteUrl: r.inviteUrl,
                    emailed: r.emailed,
                  };
                });
              }}
            >
              <p className={ru.muted}>
                Ask the student for an email they already open. The link goes there, so they can set a password for {login.email}.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className={`${ru.label} min-w-[240px] flex-1`}>
                  Email they can open
                  <input className={ru.input} type="email" required value={notifyEmail} onChange={(e) => setNotifyEmail(e.target.value)} />
                </label>
                <button type="submit" className={ru.btnPrimary} disabled={busy}>
                  {busy ? 'Sending…' : 'Send password link'}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : mode === 'idle' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p className={`${ru.muted} mr-auto`}>Without a login the student can't see their own records, and their course marks don't reach this record.</p>
          <button type="button" className={ru.btnPrimary} onClick={() => setMode('new')}>
            Give student login
          </button>
          <button type="button" className={ru.btnSecondary} onClick={() => setMode('link')}>
            Link existing login
          </button>
        </div>
      ) : mode === 'new' ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const r = (await sisPeople.grantLogin(recordId, email, notifyEmail)).data;
              const sentTo = r.notifyEmail || notifyEmail;
              const ready = r.emailed
                ? `Sent to ${sentTo}.`
                : `Copy this link and send it to ${sentTo}.`;
              return {
                message: r.created
                  ? `Login created for ${r.email}. ${ready} They set a password, then sign in as ${r.email}.`
                  : `Linked to the existing login ${r.email}.`,
                inviteUrl: r.inviteUrl,
                emailed: r.emailed,
              };
            });
          }}
        >
          <label className={`${ru.label} max-w-md`}>
            Email they will sign in with
            <span className={`${ru.muted} mb-1 block font-normal`}>This can be a new school address. It is what they type on the sign-in page.</span>
            <input className={ru.input} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className={`${ru.label} max-w-md`}>
            Email they can open
            <span className={`${ru.muted} mb-1 block font-normal`}>Ask the student. The set-password link is sent here, not to the new school address.</span>
            <input className={ru.input} type="email" required value={notifyEmail} onChange={(e) => setNotifyEmail(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={ru.btnPrimary} disabled={busy}>
              {busy ? 'Saving…' : 'Create login'}
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setMode('idle')}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <StudentAccountPicker className="min-w-[260px] flex-1" label="Find the student's login" picked={pick} onPick={setPick} />
          <button
            type="button"
            className={ru.btnPrimary}
            disabled={!pick || busy}
            onClick={() => pick && void act(async () => (await sisPeople.update(recordId, { userId: pick._id }), { message: 'Login linked.' }))}
          >
            Link
          </button>
          <button type="button" className={ru.btnGhost} onClick={() => setMode('idle')}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

export function RegistrarRecordDetail() {
  const { recordId = '' } = useParams();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: StudentTab = TABS.find((t) => t.id === params.get('tab'))?.id || 'overview';
  const openTab = (id: StudentTab) => {
    setNotice('');
    setParams(id === 'overview' ? {} : { tab: id }, { replace: true });
  };
  const [placing, setPlacing] = useState<{ classLevel: string; section: string; rollNumber: string } | null>(null);
  /** The details as last loaded, so a save elsewhere on the page never wipes what is being typed. */
  const loaded = useRef<{ id: string; text: string }>({ id: '', text: '' });
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  // Search and Home open "Change class" straight away with ?do=class.
  const startPlacing = params.get('do') === 'class' && detail?.student.status === 'enrolled';
  useEffect(() => {
    if (!startPlacing || !detail) return;
    const { classLevel = '', section = '', rollNumber = '' } = detail.student;
    setPlacing({ classLevel, section, rollNumber });
    setParams({}, { replace: true });
  }, [startPlacing, detail, setParams]);
  const [guardianForm, setGuardianForm] = useState<typeof NEW_GUARDIAN | null>(null);
  const [consentForm, setConsentForm] = useState<typeof NEW_CONSENT | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await sisPeople.get(recordId);
      const fresh = toDraft(res.data.student);
      const before = loaded.current;
      loaded.current = { id: recordId, text: JSON.stringify(fresh) };
      setDetail(res.data);
      setDraft((d) => (d && before.id === recordId && JSON.stringify(d) !== before.text ? d : fresh));
    } catch (err) {
      setError(errorMessage(err, 'Could not load this student'));
    }
  }, [recordId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setNotice('');
    setError('');
    setPlacing(null);
  }, [recordId]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await fn();
      setNotice(ok);
      await load();
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (!detail || !draft) {
    return (
      <div className={ru.page}>
        {error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}
        <Link to="/registrar/records" className={ru.link}>
          ← All student records
        </Link>
      </div>
    );
  }

  const s = detail.student;
  const unsaved = JSON.stringify(draft) !== loaded.current.text;
  const role = String(user?.role || '');
  const set = (key: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setDraft((d) => (d ? { ...d, [key]: e.target.value } : d));
  const input = (key: keyof Draft, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={ru.label}>
      {label}
      <input className={ru.input} value={draft[key]} onChange={set(key)} {...props} />
    </label>
  );
  const select = (key: keyof Draft, label: string, options: Record<string, string>) => (
    <label className={ru.label}>
      {label}
      <select className={ru.select} value={draft[key]} onChange={set(key)}>
        {Object.entries(options).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  const guardianName = (id?: string | null) => {
    const g = detail.guardians.find((x) => x.guardian?._id === id);
    return g ? fullName(g.guardian) : 'Student (adult)';
  };

  return (
    <div className={ru.page}>
      <div className="space-y-4 print:hidden">
        <Link to="/registrar/records" className={ru.link}>
          ← All student records
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <StudentPhoto studentId={recordId} hasPhoto={Boolean(s.photoFileId)} onChange={() => void load()} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className={ru.title}>{fullName(s)}</h2>
              <span className={s.status === 'enrolled' ? ru.pillOk : ru.pillOff}>{STATUS_LABELS[s.status]}</span>
            </div>
            <p className={ru.muted}>
              Adm {s.admissionNumber}
              {s.classLevel ? ` · Class ${s.classLevel}${s.section ? `-${s.section}` : ''}` : ''}
              {s.rollNumber ? ` · Roll ${s.rollNumber}` : ''}
            </p>
          </div>
        </div>

        <StudentJourney student={s} />

        <div className="flex flex-wrap gap-2">
          <Link to={`/registrar/certificates?student=${recordId}`} className={ru.btnPrimary}>
            Issue certificate
          </Link>
          {s.status === 'enrolled' && (
            <button
              type="button"
              className={ru.btnSecondary}
              aria-expanded={Boolean(placing)}
              onClick={() => setPlacing(placing ? null : { classLevel: s.classLevel || '', section: s.section || '', rollNumber: s.rollNumber || '' })}
            >
              Change class
            </button>
          )}
          {['enrolled', 'alumni'].includes(s.status) && (
            <Link to={`/registrar/records/${recordId}/leaving`} className={ru.btnSecondary}>
              {s.status === 'alumni' ? 'Leaving certificates' : 'Leaving school'}
            </Link>
          )}
        </div>

        {placing && (
          <form
            aria-label="Change class"
            className={`${ru.cardMuted} flex flex-wrap items-end gap-3`}
            onSubmit={async (e) => {
              e.preventDefault();
              const next = placing;
              const ok = await run(() => sisPeople.update(recordId, next), `${s.firstName} is now in class ${next.classLevel}${next.section ? `-${next.section}` : ''}`);
              if (!ok) return;
              setPlacing(null);
              // Details being typed stay as they are, but must not put the old class back when saved.
              setDraft((d) => (d ? { ...d, ...next } : d));
            }}
          >
            <div className="min-w-[180px]">
              <ClassGroupFields label="New class" required classLevel={placing.classLevel} section={placing.section} onChange={(c) => setPlacing((p) => (p ? { ...p, ...c } : p))} />
            </div>
            <label className={`${ru.label} w-40`}>
              New roll number
              <input className={ru.input} value={placing.rollNumber} onChange={(e) => setPlacing((p) => (p ? { ...p, rollNumber: e.target.value } : p))} />
            </label>
            <button type="submit" className={ru.btnPrimary} disabled={saving || !placing.classLevel}>
              {saving ? 'Saving…' : 'Save class'}
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setPlacing(null)}>
              Cancel
            </button>
          </form>
        )}

        <div className={ru.nav} role="tablist" aria-label="Student">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? ru.navLinkActive : ru.navLink} onClick={() => openTab(t.id)}>
              {t.label}
              {t.id === 'details' && unsaved && (
                <span className="ml-1.5 text-amber-700" title="Not saved yet">
                  •<span className="sr-only"> not saved yet</span>
                </span>
              )}
            </button>
          ))}
        </div>

        {error && <div className={ru.alertError}>{error}</div>}
        {notice && (
          <div className={ru.alertOk} role="status">
            {notice}
          </div>
        )}
      </div>

      {tab === 'overview' && <StudentCollegeCard detail={detail} recordId={recordId} onChanged={() => void load()} />}
      {tab === 'overview' && <StudentOverview detail={detail} openTab={openTab} />}
      {tab === 'fees' && (
        <>
          {role !== 'admin' && <p className={`${ru.muted} print:hidden`}>View only. The accountant or a school admin takes payments.</p>}
          <FeesCollect key={recordId} embedded canWrite={role === 'admin'} isAdmin={role === 'admin'} initialStudentId={recordId} />
        </>
      )}
      {tab === 'attendance' && <StudentAttendanceTab studentId={recordId} />}
      {tab === 'results' && s.college?.semester && <CollegeResultsTab studentId={recordId} userId={detail.login?._id || null} />}
      {tab === 'results' && !s.college?.semester && <StudentResultsTab studentId={recordId} userId={detail.login?._id || null} openTab={openTab} />}

      {tab === 'details' && (
        <>
          <StudentLoginCard detail={detail} recordId={recordId} onChanged={() => void load()} />

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => sisPeople.update(recordId, fromDraft(draft)), 'Student record saved');
            }}
          >
            <section className={ru.card}>
              <h3 className={ru.sectionTitle}>Student</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {input('firstName', 'First name', { required: true })}
                {input('middleName', 'Middle name')}
                {input('lastName', 'Last name')}
                {input('nameRegional', 'Name in regional script')}
                {input('dateOfBirth', 'Date of birth', { type: 'date' })}
                {select('gender', 'Gender', { undisclosed: 'Not stated', female: 'Female', male: 'Male', other: 'Other' })}
                {select('socialCategory', 'Category', {
                  undisclosed: 'Not stated',
                  general: 'General',
                  obc: 'OBC',
                  sc: 'SC',
                  st: 'ST',
                  ews: 'EWS',
                  other: 'Other',
                })}
                {input('bloodGroup', 'Blood group')}
                {select('status', 'Status', STATUS_LABELS)}
                {input('admissionDate', 'Admission date', { type: 'date' })}
                <ClassGroupFields
                  classLevel={draft.classLevel}
                  section={draft.section}
                  onChange={({ classLevel, section }) => setDraft((d) => (d ? { ...d, classLevel, section } : d))}
                />
                {input('rollNumber', 'Roll number')}
                {input('house', 'House')}
                {input('previousSchool', 'Previous school')}
              </div>
            </section>

            <section className={ru.card}>
              <h3 className={ru.sectionTitle}>Government IDs</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {input('apaarId', 'APAAR ID (12 digits)', { inputMode: 'numeric' })}
                <div className={ru.label}>
                  APAAR status
                  <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                    {APAAR_LABEL[(s.ids?.apaarStatus || 'not_started') as ApaarStatus]}
                  </p>
                </div>
                {input('pen', 'PEN (UDISE+)', { inputMode: 'numeric' })}
                {input('boardRegistrationNumber', 'Board registration number')}
                {input('aadhaar', `Aadhaar${s.ids?.aadhaarLast4 ? ` (on file: XXXX XXXX ${s.ids.aadhaarLast4})` : ''}`, {
                  inputMode: 'numeric',
                  placeholder: 'Only the last 4 digits are kept',
                  autoComplete: 'off',
                })}
              </div>
            </section>

            <section className={ru.card}>
              <h3 className={ru.sectionTitle}>For UDISE+ and board registration</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {input('motherTongue', 'Mother tongue')}
                {input('religion', 'Religion')}
                {input('medium', 'Medium of instruction')}
                {input('nationality', 'Nationality')}
                {select('minority', 'Minority', { no: 'No', yes: 'Yes' })}
                {select('bpl', 'BPL card', { no: 'No', yes: 'Yes' })}
                {select('aay', 'Antyodaya (AAY) card', { no: 'No', yes: 'Yes' })}
                {select('cwsn', 'Child with special needs', { no: 'No', yes: 'Yes' })}
                {draft.cwsn === 'yes' && input('disabilityType', 'Type of impairment')}
                <label className={`${ru.label} sm:col-span-3`}>
                  Board subjects (code and name, one per line)
                  <textarea className={`${ru.input} min-h-[80px]`} value={draft.boardSubjects} onChange={set('boardSubjects')} placeholder={'184 English Language and Literature\n041 Mathematics Standard'} />
                </label>
              </div>
            </section>

            <section className={ru.card}>
              <h3 className={ru.sectionTitle}>Contact and address</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {input('phone', 'Phone', { type: 'tel' })}
                {input('email', 'Email', { type: 'email' })}
                {input('line1', 'Address')}
                {input('city', 'City or village')}
                {input('district', 'District')}
                {input('state', 'State')}
                {input('pincode', 'PIN code', { inputMode: 'numeric' })}
              </div>
            </section>

            <section className={ru.card}>
              <h3 className={ru.sectionTitle}>Medical (Office staff and School admin only)</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {(['allergies', 'conditions', 'emergencyNotes'] as const).map((k) => (
                  <label key={k} className={ru.label}>
                    {k === 'allergies' ? 'Allergies' : k === 'conditions' ? 'Conditions' : 'Emergency notes'}
                    <textarea className={`${ru.input} min-h-[80px]`} value={draft[k]} onChange={set(k)} />
                  </label>
                ))}
              </div>
            </section>

            <div className="flex justify-end">
              <button type="submit" className={ru.btnPrimary} disabled={saving}>
                {saving ? 'Saving…' : 'Save student record'}
              </button>
            </div>
          </form>
        </>
      )}

      {tab === 'family' && (
        <>
          <section className={ru.card}>
            <div className={ru.cardHead}>
              <h3 className={ru.cardTitle}>Parents and guardians</h3>
              <button type="button" className={ru.cardAction} onClick={() => setGuardianForm(guardianForm ? null : { ...NEW_GUARDIAN })}>
                {guardianForm ? 'Cancel' : 'Add guardian'}
              </button>
            </div>
            {guardianForm && (
              <form
                className="mb-4 grid gap-3 sm:grid-cols-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const { relationship, isPrimary, ...guardian } = guardianForm;
                  const ok = await run(
                    () => sisPeople.addGuardian(recordId, { guardian, link: { relationship, isPrimary } }),
                    'Guardian added'
                  );
                  if (ok) setGuardianForm(null);
                }}
              >
                {(['firstName', 'lastName', 'phone', 'email'] as const).map((k) => (
                  <label key={k} className={ru.label}>
                    {{ firstName: 'First name', lastName: 'Last name', phone: 'Phone', email: 'Email' }[k]}
                    <input
                      className={ru.input}
                      required={k === 'firstName'}
                      value={guardianForm[k]}
                      onChange={(e) => setGuardianForm((g) => (g ? { ...g, [k]: e.target.value } : g))}
                    />
                  </label>
                ))}
                <label className={ru.label}>
                  Relationship
                  <select
                    className={ru.select}
                    value={guardianForm.relationship}
                    onChange={(e) => setGuardianForm((g) => (g ? { ...g, relationship: e.target.value } : g))}
                  >
                    {RELATIONSHIPS.map((r) => (
                      <option key={r} value={r}>
                        {cap(r)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={guardianForm.isPrimary}
                    onChange={(e) => setGuardianForm((g) => (g ? { ...g, isPrimary: e.target.checked } : g))}
                  />
                  Primary contact
                </label>
                <div className="sm:col-span-3 flex justify-end">
                  <button type="submit" className={ru.btnPrimary} disabled={saving}>
                    Add guardian
                  </button>
                </div>
              </form>
            )}
            <ul className="space-y-3">
              {detail.guardians.map(({ link, guardian }) => (
                <GuardianCard
                  key={link._id}
                  link={link}
                  guardian={guardian}
                  busy={saving}
                  onLink={(body) => run(() => sisPeople.updateLink(link._id, body), 'Guardian updated')}
                  onSave={async (body) => {
                    const ok = await run(async () => {
                      await sisPeople.updateGuardian(guardian._id, {
                        firstName: body.firstName,
                        lastName: body.lastName,
                        phone: body.phone,
                        email: body.email,
                      });
                      if (body.relationship !== link.relationship) {
                        await sisPeople.updateLink(link._id, { relationship: body.relationship });
                      }
                    }, 'Guardian details saved');
                    return ok;
                  }}
                  onRemove={() => run(() => sisPeople.removeLink(link._id), 'Guardian removed from this student')}
                  onChanged={load}
                />
              ))}
              {!detail.guardians.length && <li className={ru.muted}>No guardians yet.</li>}
            </ul>
          </section>

          <section className={ru.card}>
            <div className={ru.cardHead}>
              <h3 className={ru.cardTitle}>Consent</h3>
              <button type="button" className={ru.cardAction} onClick={() => setConsentForm(consentForm ? null : { ...NEW_CONSENT })}>
                {consentForm ? 'Cancel' : 'Record a decision'}
              </button>
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              {Object.entries(CONSENT_PURPOSES).map(([p, label]) => {
                const d = detail.currentConsent[p];
                if (!d) return null;
                return (
                  <span key={p} className={d === 'granted' ? ru.pillOk : ru.pillWarn}>
                    {label}: {d}
                  </span>
                );
              })}
            </div>
            {consentForm && (
              <form
                className="mb-4 grid gap-3 sm:grid-cols-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await run(
                    () =>
                      sisPeople.recordConsent(recordId, {
                        ...consentForm,
                        guardianId: consentForm.guardianId || undefined,
                      }),
                    'Consent decision recorded'
                  );
                  if (ok) setConsentForm(null);
                }}
              >
                <label className={ru.label}>
                  For
                  <select
                    className={ru.select}
                    value={consentForm.purpose}
                    onChange={(e) => setConsentForm((c) => (c ? { ...c, purpose: e.target.value } : c))}
                  >
                    {Object.entries(CONSENT_PURPOSES).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ru.label}>
                  Decision
                  <select
                    className={ru.select}
                    value={consentForm.decision}
                    onChange={(e) => setConsentForm((c) => (c ? { ...c, decision: e.target.value } : c))}
                  >
                    <option value="granted">Granted</option>
                    <option value="refused">Refused</option>
                    <option value="withdrawn">Withdrawn</option>
                  </select>
                </label>
                <label className={ru.label}>
                  Given by
                  <select
                    className={ru.select}
                    value={consentForm.guardianId}
                    onChange={(e) => setConsentForm((c) => (c ? { ...c, guardianId: e.target.value } : c))}
                  >
                    <option value="">Student (adult)</option>
                    {detail.guardians.map(({ guardian }) => (
                      <option key={guardian._id} value={guardian._id}>
                        {fullName(guardian)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ru.label}>
                  How
                  <select
                    className={ru.select}
                    value={consentForm.method}
                    onChange={(e) => setConsentForm((c) => (c ? { ...c, method: e.target.value } : c))}
                  >
                    {Object.entries(CONSENT_METHODS).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`${ru.label} sm:col-span-2`}>
                  Note
                  <input
                    className={ru.input}
                    value={consentForm.note}
                    onChange={(e) => setConsentForm((c) => (c ? { ...c, note: e.target.value } : c))}
                  />
                </label>
                <div className="sm:col-span-3 flex justify-end">
                  <button type="submit" className={ru.btnPrimary} disabled={saving}>
                    Record decision
                  </button>
                </div>
              </form>
            )}
            <ul className={ru.list}>
              {detail.consents.map((c) => (
                <li key={c._id} className={`${ru.listItem} flex flex-wrap justify-between gap-2`}>
                  <span>
                    <strong>{CONSENT_PURPOSES[c.purpose] || c.purpose}</strong>: {c.decision} by {guardianName(c.guardianId)}
                    {c.note ? ` · ${c.note}` : ''}
                  </span>
                  <span className={ru.muted}>
                    {new Date(c.decidedAt).toLocaleDateString()} · {CONSENT_METHODS[c.method] || c.method}
                  </span>
                </li>
              ))}
              {!detail.consents.length && <li className={ru.empty}>No consent decisions recorded.</li>}
            </ul>
          </section>
          <StudentSiblings studentId={recordId} />
        </>
      )}
      {tab === 'papers' && (
        <>
          <StudentCertificates studentId={recordId} />
          <div className="print:hidden">
            <StudentPapers studentId={recordId} />
          </div>
        </>
      )}
      {tab === 'history' && <StudentHistory studentId={recordId} startOpen />}
    </div>
  );
}

function GuardianCard({
  link,
  guardian,
  busy,
  onLink,
  onSave,
  onRemove,
  onChanged,
}: {
  link: GuardianLink;
  guardian: Guardian;
  busy: boolean;
  onLink: (body: Partial<GuardianLink>) => Promise<unknown>;
  onSave: (body: { firstName: string; lastName: string; phone: string; email: string; relationship: string }) => Promise<boolean | void>;
  onRemove: () => Promise<unknown>;
  onChanged?: () => unknown;
}) {
  const [custody, setCustody] = useState(link.custodyNote || '');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    firstName: guardian.firstName || '',
    lastName: guardian.lastName || '',
    phone: guardian.phone || '',
    email: guardian.email || '',
    relationship: link.relationship,
  });
  const [access, setAccess] = useState<{ inviteUrl: string | null; message: string; error?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const startEdit = () => {
    setForm({
      firstName: guardian.firstName || '',
      lastName: guardian.lastName || '',
      phone: guardian.phone || '',
      email: guardian.email || '',
      relationship: link.relationship,
    });
    setEditing(true);
  };
  const grant = async () => {
    setCopied(false);
    try {
      const r = await sisPeople.grantAppAccess(guardian._id);
      setAccess({
        inviteUrl: r.data.inviteUrl,
        message: r.data.inviteUrl
          ? `Set-up link emailed to ${r.data.email}. You can also send it on WhatsApp. It works for 7 days.`
          : `${r.data.email} already has a parent login. It now sees this child.`,
      });
      onChanged?.();
    } catch (err) {
      setAccess({ inviteUrl: null, message: errorMessage(err, 'Could not give app access'), error: true });
    }
  };
  const revoke = async () => {
    if (!window.confirm(`Stop ${fullName(guardian)} seeing their children in the parent app?`)) return;
    try {
      await sisPeople.revokeAppAccess(guardian._id);
      setAccess({ inviteUrl: null, message: 'Parent app access removed.' });
      onChanged?.();
    } catch (err) {
      setAccess({ inviteUrl: null, message: errorMessage(err, 'Could not remove access'), error: true });
    }
  };
  const toggle = (key: keyof GuardianLink, label: string) => (
    <label className="flex items-center gap-1.5 text-sm text-gray-700 dark:text-gray-300">
      <input type="checkbox" disabled={busy} checked={Boolean(link[key])} onChange={(e) => void onLink({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  const setField = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));
  return (
    <li className={ru.cardMuted}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        {editing ? (
          <form
            className="grid min-w-[240px] flex-1 gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              void onSave(form).then((ok) => {
                if (ok) setEditing(false);
              });
            }}
          >
            {(
              [
                ['firstName', 'First name'],
                ['lastName', 'Last name'],
                ['phone', 'Phone'],
                ['email', 'Email'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className={ru.label}>
                {label}
                <input className={ru.input} required={key === 'firstName'} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} value={form[key]} onChange={setField(key)} />
              </label>
            ))}
            <label className={ru.label}>
              Relationship
              <select className={ru.select} value={form.relationship} onChange={setField('relationship')}>
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {cap(r)}
                  </option>
                ))}
              </select>
            </label>
            <p className={`${ru.muted} sm:col-span-3`}>Name, phone, and email are shared with every student this parent is linked to. Relationship is for this student.</p>
            <div className="flex justify-end gap-2 sm:col-span-3">
              <button type="button" className={ru.btnGhost} disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="submit" className={ru.btnPrimary} disabled={busy}>
                Save
              </button>
            </div>
          </form>
        ) : (
          <div>
            <div className="font-medium text-gray-900 dark:text-gray-100">
              {fullName(guardian)} <span className={ru.muted}>· {cap(link.relationship)}</span>
              {link.isPrimary && <span className={`${ru.pillOk} ml-2`}>Primary</span>}
            </div>
            <div className={ru.muted}>{[guardian.phone, guardian.email].filter(Boolean).join(' · ') || 'No contact details'}</div>
          </div>
        )}
        <div className="flex shrink-0 gap-2">
          {!editing && (
            <button type="button" className={ru.btnSecondary} disabled={busy} onClick={startEdit}>
              Edit
            </button>
          )}
          <button
            type="button"
            className={ru.btnDanger}
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Remove ${fullName(guardian)} from this student?`)) void onRemove();
            }}
          >
            Remove
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        {toggle('isPrimary', 'Primary contact')}
        {toggle('canPickUp', 'Can pick up')}
        {toggle('livesWithStudent', 'Lives with student')}
        {toggle('receivesCommunication', 'Gets messages')}
        {toggle('canViewRecords', 'Sees records in app')}
        {toggle('isFeePayer', 'Pays fees')}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className={guardian.userId ? ru.pillOk : ru.pillOff}>{guardian.userId ? 'Has parent app' : 'No parent app login'}</span>
        <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => void grant()}>
          {guardian.userId ? 'Resend app link' : 'Give parent app access'}
        </button>
        {guardian.userId && (
          <button type="button" className={ru.btnGhost} disabled={busy} onClick={() => void revoke()}>
            Remove app access
          </button>
        )}
      </div>
      {access && (
        <div className={`mt-2 ${access.error ? ru.alertError : ru.alertInfo}`}>
          {access.message}
          {access.inviteUrl && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className="break-all text-xs">{access.inviteUrl}</code>
              <button
                type="button"
                className={ru.cardAction}
                onClick={() => void navigator.clipboard?.writeText(access.inviteUrl || '').then(() => setCopied(true))}
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className={`${ru.label} flex-1`}>
          Custody note
          <input className={ru.input} value={custody} onChange={(e) => setCustody(e.target.value)} placeholder="Court order or pick-up restriction" />
        </label>
        <button
          type="button"
          className={ru.btnSecondary}
          disabled={busy || custody === (link.custodyNote || '')}
          onClick={() => void onLink({ custodyNote: custody })}
        >
          Save note
        </button>
      </div>
    </li>
  );
}

export default RegistrarRecordDetail;
