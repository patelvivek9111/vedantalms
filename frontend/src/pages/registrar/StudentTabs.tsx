import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import StudentCourseGradesPanel from '../../components/grades/StudentCourseGradesPanel';
import { CertificateView } from '../exams/CertificateView';
import { ResultsView } from '../college/DegreeAudit';
import { ReportCardView } from '../exams/ReportCardView';
import { Ledger, dateIn, feesApi, inr } from '../fees/feesApi';
import type { ParentCourseGradebook } from '../parent/parentApi';
import { STATUS_LABEL, StudentAttendance, attendanceApi } from './attendanceApi';
import { CERT_LABEL, Certificate, certificatesApi } from './certificatesApi';
import { StudentResults, collegeApi } from './collegeApi';
import { RESULT_LABEL, ReportCard, examsApi } from './examsApi';
import { registrarGet } from './registrarApi';
import { ru } from './registrarUi';
import { StudentDetail, StudentRecord, errorMessage, fullName } from './sisPeopleApi';
import { currentAcademicYear } from './timetableApi';

export const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'fees', label: 'Fees' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'results', label: 'Results' },
  { id: 'details', label: 'Details' },
  { id: 'family', label: 'Family' },
  { id: 'papers', label: 'Papers' },
  { id: 'history', label: 'History' },
] as const;
export type StudentTab = (typeof TABS)[number]['id'];
type OpenTab = (id: StudentTab) => void;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthYear = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
/** School years start on 1 April. */
const yearStart = () => `${currentAcademicYear().slice(0, 4)}-04-01`;
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Loads one thing for a student. `undefined` while loading, `null` if it could not be read. */
function useStudentData<T>(load: () => Promise<{ data: T }>, deps: unknown[]): { data: T | null | undefined; error: string } {
  const [state, setState] = useState<{ data: T | null | undefined; error: string }>({ data: undefined, error: '' });
  useEffect(() => {
    let live = true;
    setState({ data: undefined, error: '' });
    load()
      .then((r) => live && setState({ data: r?.data ?? null, error: '' }))
      .catch((err) => live && setState({ data: null, error: errorMessage(err, 'Could not load this. Try again.') }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Where the student is, from admission to leaving. */
export function StudentJourney({ student: s }: { student: StudentRecord }) {
  const cls = s.classLevel ? `${s.classLevel}${s.section ? `-${s.section}` : ''}` : '';
  const admitted = `Admitted${s.admissionDate ? ` ${monthYear(s.admissionDate)}` : ''}`;
  const place = s.college?.semester ? `Semester ${s.college.semester}` : '';
  const left = { alumni: 'Passed out', transferred: 'Transferred', withdrawn: 'Withdrawn' }[s.status as string];
  const steps: { text: string; state: 'done' | 'now' | 'later' }[] = left
    ? [
        { text: admitted, state: 'done' },
        { text: place ? `Last in ${place.toLowerCase()}` : cls ? `Last class ${cls}` : 'Studied here', state: 'done' },
        { text: `${left}${s.leftDate ? ` ${monthYear(s.leftDate)}` : ''}`, state: 'now' },
      ]
    : s.status === 'applicant'
      ? [
          { text: 'Applied', state: 'now' },
          { text: 'Admitted', state: 'later' },
          { text: 'Leaves or passes out', state: 'later' },
        ]
      : [
          { text: admitted, state: 'done' },
          { text: place || (cls ? `Class ${cls}, ${[currentAcademicYear(), s.classYear || ''].sort().pop()}` : 'Not in a class yet'), state: 'now' },
          { text: place ? 'Semester end' : 'Year end in March', state: 'later' },
          { text: 'Leaves or passes out', state: 'later' },
        ];
  const bar = { done: 'bg-ms-accent', now: 'bg-amber-400', later: 'bg-ms-line' };
  return (
    <ol className="flex gap-2" aria-label="From admission to leaving">
      {steps.map((x) => (
        <li key={x.text} className="min-w-0 flex-1" aria-current={x.state === 'now' ? 'step' : undefined}>
          <div className={`h-1.5 rounded-full ${bar[x.state]}`} />
          <p className={`mt-1.5 text-[14px] leading-snug ${x.state === 'now' ? 'font-semibold text-ms-ink' : 'text-ms-muted'}`}>{x.text}</p>
        </li>
      ))}
    </ol>
  );
}

function OverviewCard({ title, onOpen, openLabel, children }: { title: string; onOpen: () => void; openLabel: string; children: React.ReactNode }) {
  return (
    <section className={ru.card} aria-label={title}>
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>{title}</h3>
        <button type="button" className={ru.cardAction} onClick={onOpen}>
          {openLabel}
        </button>
      </div>
      {children}
    </section>
  );
}
const Big = ({ children }: { children: React.ReactNode }) => <p className="text-[24px] font-semibold leading-tight tabular-nums text-ms-ink">{children}</p>;

function feeLines(l: Ledger): { big: string; small: string } {
  const overdue = l.summary.overdue + l.summary.lateFeeDue;
  const next = l.bills.find((b) => !b.overdue && b.balance > 0 && b.status !== 'cancelled');
  const nextText = next ? `${inr(next.balance)} due ${dateIn(next.dueDate)}` : '';
  if (overdue > 0) return { big: `${inr(overdue)} overdue`, small: nextText ? `Next: ${nextText}` : 'Nothing else due' };
  if (next) return { big: 'Nothing overdue', small: `Next: ${nextText}` };
  return l.bills.some((b) => b.status !== 'cancelled') ? { big: 'All paid', small: `${inr(l.summary.paid)} paid` } : { big: 'No bills yet', small: 'Bills come from a fee plan or a one-off charge.' };
}

/** The first thing staff see: how the student is doing, who to call and what is missing. */
export function StudentOverview({ detail, openTab }: { detail: StudentDetail; openTab: OpenTab }) {
  const s = detail.student;
  const id = s._id;
  const fees = useStudentData(() => feesApi.ledger(id), [id]);
  const att = useStudentData(() => attendanceApi.student(id, { from: yearStart() }), [id]);
  const inCollege = Boolean(s.college?.semester);
  const card = useStudentData<ReportCard | null>(() => (inCollege ? Promise.resolve({ data: null }) : examsApi.reportCard(id)), [id, inCollege]);
  const uni = useStudentData<StudentResults | null>(() => (inCollege ? collegeApi.results(id) : Promise.resolve({ data: null })), [id, inCollege]);
  const papers = useStudentData(() => registrarGet<{ data: { documents: { type: string; status: string }[] } }>(`/api/sis/students/${id}/documents`), [id]);

  const main = detail.guardians.find((g) => g.link.isPrimary) || detail.guardians[0];
  const absent = att.data?.months?.find((m) => m.month === thisMonth())?.counts.absent || 0;
  const money = fees.data?.summary ? feeLines(fees.data) : null;
  const overall = card.data?.overall;
  const studying = s.status === 'enrolled';

  const missing: { text: string; tab: StudentTab }[] = [];
  if (studying) {
    if (inCollege ? !s.programId : !s.classLevel || !s.section) missing.push({ text: inCollege ? 'Programme' : 'Class and section', tab: inCollege ? 'overview' : 'details' });
    if (!s.dateOfBirth) missing.push({ text: 'Date of birth', tab: 'details' });
    if (!main) missing.push({ text: 'Parent or guardian', tab: 'family' });
    else if (!detail.guardians.some((g) => g.guardian?.userId)) missing.push({ text: 'Parent app access', tab: 'family' });
    if (!detail.login) missing.push({ text: 'Student login', tab: 'details' });
    if (!s.ids?.apaarId) missing.push({ text: 'APAAR ID', tab: 'details' });
    const docs = papers.data?.documents;
    if (docs && !docs.some((d) => d.type === 'Birth certificate')) missing.push({ text: 'Birth certificate', tab: 'papers' });
    docs?.filter((d) => d.status === 'pending').forEach((d) => missing.push({ text: d.type, tab: 'papers' }));
  }

  const know: { label: string; text: string }[] = [
    { label: 'Allergies', text: s.medical?.allergies || '' },
    { label: 'Medical', text: s.medical?.conditions || '' },
    { label: 'In an emergency', text: s.medical?.emergencyNotes || '' },
    ...detail.guardians.map((g) => ({ label: `Custody note (${fullName(g.guardian)})`, text: g.link.custodyNote || '' })),
    { label: 'Fees', text: fees.data?.hold?.onHold ? 'On hold, so certificates and report cards are held' : '' },
  ].filter((x) => x.text);

  const wait = (x: { data: unknown; error: string }) => (x.data === undefined ? <p className={ru.muted}>Loading…</p> : <p className={ru.muted}>{x.error || 'Nothing to show'}</p>);

  return (
    <div className="space-y-4">
      {know.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[16px] text-amber-900" role="note" aria-label="Good to know">
          {know.map((k) => (
            <p key={k.label}>
              <strong>{k.label}:</strong> {k.text}
            </p>
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <OverviewCard title="Fees" openLabel="Bills and receipts" onOpen={() => openTab('fees')}>
          {money ? (
            <>
              <Big>{money.big}</Big>
              <p className={`${ru.muted} mt-1`}>{money.small}</p>
            </>
          ) : (
            wait(fees)
          )}
        </OverviewCard>
        <OverviewCard title="Attendance" openLabel="Month by month" onOpen={() => openTab('attendance')}>
          {att.data ? (
            <>
              <Big>{att.data.percent === null ? 'Not marked yet' : `${att.data.percent}%`}</Big>
              <p className={`${ru.muted} mt-1`}>
                {att.data.percent === null ? 'No registers this school year.' : absent ? `Absent ${absent} ${absent === 1 ? 'day' : 'days'} this month` : 'Not absent this month'}
              </p>
            </>
          ) : (
            wait(att)
          )}
        </OverviewCard>
        <OverviewCard title="Results" openLabel="Marks" onOpen={() => openTab('results')}>
          {inCollege ? (
            uni.data ? (
              <>
                <Big>{uni.data.cgpa === null ? 'No exam results yet' : `CGPA ${uni.data.cgpa}`}</Big>
                <p className={`${ru.muted} mt-1`}>
                  {uni.data.semesters.length ? `${uni.data.creditsEarned} credits earned${uni.data.backlogs.length ? ` · Still to pass ${uni.data.backlogs.join(', ')}` : ''}` : 'Results appear once university marks are entered.'}
                </p>
              </>
            ) : (
              wait(uni)
            )
          ) : card.data ? (
            <>
              <Big>{overall?.percent == null ? 'No exam results yet' : `${overall.percent}%${overall.grade ? ` · ${overall.grade}` : ''}`}</Big>
              <p className={`${ru.muted} mt-1`}>
                {overall?.percent == null
                  ? detail.login
                    ? 'Course marks are under Marks.'
                    : 'Course marks need a student login.'
                  : `${overall.result ? `${RESULT_LABEL[overall.result]} · ` : ''}School exams ${card.data.academicYear}`}
              </p>
            </>
          ) : (
            wait(card)
          )}
        </OverviewCard>
        <OverviewCard title="Family" openLabel="Parents and consent" onOpen={() => openTab('family')}>
          {main ? (
            <>
              <p className="text-[17px]">
                <strong>{fullName(main.guardian)}</strong>, {main.link.relationship}
              </p>
              <p className={`${ru.muted} mt-1`}>
                {main.guardian.phone ? (
                  <a className={ru.link} href={`tel:${main.guardian.phone.replace(/\s+/g, '')}`}>
                    {main.guardian.phone}
                  </a>
                ) : (
                  'No phone number'
                )}
                {' · '}
                {main.guardian.userId ? 'Uses the parent app' : 'No parent app login'}
              </p>
              {detail.guardians.length > 1 && <p className={`${ru.muted} mt-1`}>{detail.guardians.length - 1} more on the record</p>}
            </>
          ) : (
            <p className={ru.muted}>No parent or guardian yet.</p>
          )}
        </OverviewCard>
      </div>
      {studying && (
        <section className={ru.card} aria-label="Still missing">
          <h3 className={ru.sectionTitle}>Still missing</h3>
          {missing.length ? (
            <ul className="flex flex-wrap gap-2">
              {missing.map((m) => (
                <li key={m.text}>
                  <button type="button" className={ru.btnSecondary} onClick={() => openTab(m.tab)}>
                    {m.text}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={ru.muted}>{papers.data === undefined ? 'Checking…' : 'Nothing. This record is complete.'}</p>
          )}
        </section>
      )}
    </div>
  );
}

export function StudentAttendanceTab({ studentId }: { studentId: string }) {
  const { data, error } = useStudentData<StudentAttendance>(() => attendanceApi.student(studentId, { from: yearStart() }), [studentId]);
  if (error) return <div className={ru.alertError}>{error}</div>;
  if (!data) return <p className={ru.muted}>Loading…</p>;
  if (!data.daysCounted && !data.months.length) return <div className={`${ru.card} ${ru.empty}`}>No registers for this student in {currentAcademicYear()} yet.</div>;
  const kpis = [
    ['Attendance', data.percent === null ? '–' : `${data.percent}%`],
    ['Days counted', data.daysCounted],
    ['Absent', data.counts.absent],
    ['On leave', data.counts.leave],
  ] as const;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map(([label, value]) => (
          <div key={label} className={ru.kpi}>
            <div className={ru.kpiLabel}>{label}</div>
            <div className={ru.kpiValue}>{value}</div>
          </div>
        ))}
      </div>
      <section className={ru.card}>
        <h3 className={ru.sectionTitle}>Month by month, {currentAcademicYear()}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[16px]" aria-label="Attendance by month">
            <thead className="text-[15px] text-ms-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Month</th>
                <th className="px-3 py-2 text-right font-medium">%</th>
                <th className="px-3 py-2 text-right font-medium">Days</th>
                <th className="px-3 py-2 text-right font-medium">Absent</th>
                <th className="px-3 py-2 text-right font-medium">Late</th>
                <th className="py-2 pl-3 text-right font-medium">Leave</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ms-line tabular-nums">
              {data.months
                .slice()
                .reverse()
                .map((m) => (
                  <tr key={m.month}>
                    <td className="py-2.5 pr-3">{monthYear(`${m.month}-01`)}</td>
                    <td className="px-3 py-2.5 text-right font-medium">{m.percent ?? '–'}</td>
                    <td className="px-3 py-2.5 text-right">{m.daysCounted}</td>
                    <td className="px-3 py-2.5 text-right">{m.counts.absent}</td>
                    <td className="px-3 py-2.5 text-right">{m.counts.late}</td>
                    <td className="py-2.5 pl-3 text-right">{m.counts.leave}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className={ru.card}>
        <h3 className={ru.sectionTitle}>Last days away</h3>
        {data.recentAbsences.length ? (
          <ul className="flex flex-wrap gap-2">
            {data.recentAbsences.map((a) => (
              <li key={a.date} className={ru.pill}>
                {dateIn(a.date)} · {STATUS_LABEL[a.status]}
              </li>
            ))}
          </ul>
        ) : (
          <p className={ru.muted}>None this school year.</p>
        )}
      </section>
    </div>
  );
}

type CourseMarks = {
  liveGrades?: { courseId: string; title: string; code?: string; teacherName?: string }[];
  grades: { _id: string; term?: string; year?: number; finalPercent?: number; letterGrade?: string; course?: { title?: string } }[];
};

/** Marks from teachers' courses. They hang off the student's login, not the Office record. */
function CourseMarksSection({ userId }: { userId: string }) {
  const { data, error } = useStudentData<CourseMarks>(() => registrarGet<{ data: CourseMarks }>(`/api/registrar/students/${userId}`), [userId]);
  const [open, setOpen] = useState('');
  const loadCourse = useCallback(() => registrarGet<{ data: ParentCourseGradebook }>(`/api/registrar/students/${userId}/courses/${open}/grades`), [userId, open]);
  if (open) return <StudentCourseGradesPanel load={loadCourse} onBack={() => setOpen('')} />;
  const courses = data?.liveGrades || [];
  const finals = data?.grades || [];
  return (
    <section className={`${ru.card} print:hidden`}>
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Course marks</h3>
        <Link className={ru.cardAction} to={`/registrar/transcripts?studentId=${userId}`}>
          Report cards and transcripts
        </Link>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {data === undefined && <p className={ru.muted}>Loading…</p>}
      {data && !courses.length && !finals.length && <p className={ru.muted}>Not in any course yet.</p>}
      {courses.length > 0 && (
        <ul className={ru.list}>
          {courses.map((c) => (
            <li key={c.courseId}>
              <button type="button" className={`${ru.listItem} flex w-full flex-wrap items-center justify-between gap-2 text-left hover:bg-ms-sunk`} onClick={() => setOpen(String(c.courseId))}>
                <span>
                  <span className="font-medium">{c.title}</span>
                  {c.teacherName && <span className="block text-[15px] text-ms-muted">{c.teacherName}</span>}
                </span>
                <span className={ru.link}>See marks</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {finals.length > 0 && (
        <>
          <h4 className="mb-2 mt-4 text-[16px] font-semibold">Final grades</h4>
          <ul className={ru.list}>
            {finals.map((g) => (
              <li key={g._id} className={`${ru.listItem} flex flex-wrap justify-between gap-2`}>
                <span>
                  {g.course?.title || 'Course'} <span className={ru.muted}>{[g.term, g.year].filter(Boolean).join(' ')}</span>
                </span>
                <strong>{[g.letterGrade, g.finalPercent == null ? '' : `${g.finalPercent}%`].filter(Boolean).join(' · ') || '–'}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** University results by semester, for a student on a degree programme. */
export function CollegeResultsTab({ studentId, userId }: { studentId: string; userId: string | null }) {
  return (
    <div className="space-y-4">
      <section className={ru.card}>
        <h3 className={ru.sectionTitle}>University exams</h3>
        <ResultsView studentId={studentId} />
      </section>
      {userId && <CourseMarksSection userId={userId} />}
    </div>
  );
}

export function StudentResultsTab({ studentId, userId, openTab }: { studentId: string; userId: string | null; openTab: OpenTab }) {
  const { data: card, error } = useStudentData<ReportCard>(() => examsApi.reportCard(studentId), [studentId]);
  return (
    <div className="space-y-4">
      {userId && <CourseMarksSection userId={userId} />}
      <section className={`${ru.card} print:border-0 print:!p-0`}>
        <div className={`${ru.cardHead} print:hidden`}>
          <h3 className={ru.cardTitle}>School exams</h3>
          {card && card.rows.length > 0 && (
            <button type="button" className={ru.btnSecondary} onClick={() => window.print()}>
              Print report card
            </button>
          )}
        </div>
        {error && <div className={ru.alertError}>{error}</div>}
        {card === undefined && <p className={ru.muted}>Loading…</p>}
        {card && !card.rows.length && <p className={ru.muted}>No exam marks entered yet.</p>}
        {card && card.rows.length > 0 && (
          <>
            {card.exams.some((e) => e.status !== 'published') && <p className={`${ru.alertInfo} mb-3 print:hidden`}>Includes marks that parents can’t see yet, because the exam is not published.</p>}
            <ReportCardView card={card} />
          </>
        )}
      </section>
      {!userId && (
        <section className={`${ru.card} print:hidden`}>
          <h3 className={ru.sectionTitle}>Course marks</h3>
          <p className={ru.muted}>Marks from teachers’ courses reach this page once the student has a login.</p>
          <button type="button" className={`${ru.btnSecondary} mt-3`} onClick={() => openTab('details')}>
            Give student login
          </button>
        </section>
      )}
    </div>
  );
}

/** Certificates the school has issued to this student. */
export function StudentCertificates({ studentId }: { studentId: string }) {
  const { data, error } = useStudentData<Certificate[]>(() => certificatesApi.list({ studentId }), [studentId]);
  const [showing, setShowing] = useState<Certificate | null>(null);
  const [openError, setOpenError] = useState('');
  const open = (id: string) => {
    setOpenError('');
    certificatesApi
      .get(id)
      .then((r) => setShowing(r.data))
      .catch((err) => setOpenError(errorMessage(err, 'Could not open the certificate')));
  };
  if (showing) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2 print:hidden">
          <button type="button" className={ru.btnPrimary} onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className={ru.btnSecondary} onClick={() => setShowing(null)}>
            Back to papers
          </button>
        </div>
        <CertificateView cert={showing} />
      </div>
    );
  }
  return (
    <section className={`${ru.card} print:hidden`}>
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Certificates issued</h3>
        <Link className={ru.cardAction} to={`/registrar/certificates?student=${studentId}`}>
          Issue certificate
        </Link>
      </div>
      {(error || openError) && <div className={ru.alertError}>{error || openError}</div>}
      {data === undefined && <p className={ru.muted}>Loading…</p>}
      {data && !data.length && <p className={ru.muted}>None yet.</p>}
      {data && data.length > 0 && (
        <ul className={ru.list}>
          {data.map((c) => (
            <li key={c._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
              <span>
                <span className="font-medium">{CERT_LABEL[c.type] || cap(c.type)}</span>{' '}
                <span className={ru.muted}>
                  {c.number} · {dateIn(c.issuedAt)}
                </span>
                {c.status === 'cancelled' && <span className={`${ru.pillOff} ml-2`}>Cancelled</span>}
              </span>
              <button type="button" className={ru.btnSecondary} onClick={() => open(c._id)}>
                View and print
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
