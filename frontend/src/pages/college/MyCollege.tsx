import React, { useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { CollegeMe, FormPreview, HallTicket, Term, UNI_STATUS_LABEL, collegeApi, rupees } from '../registrar/collegeApi';
import { CourseChoice } from './CourseChoice';
import { DegreeAudit, ResultsView } from './DegreeAudit';
import { HallTicketView } from './HallTicketView';

type Tab = 'courses' | 'exams' | 'results' | 'audit';

/** The term a student most likely came for: one they can choose courses in now, else the one running now. */
export function currentTerm(terms: Term[], now = Date.now()): Term | undefined {
  const at = (d?: string) => (d ? new Date(d).getTime() : null);
  const within = (from: number | null, to: number | null) => (from !== null || to !== null) && (from === null || from <= now) && (to === null || now <= to);
  return terms.find((t) => within(at(t.enrollmentOpenDate), at(t.enrollmentCloseDate))) || terms.find((t) => within(at(t.startDate), at(t.endDate))) || terms[0];
}

/** A college student's own page: course choice, exam forms and hall tickets, results and degree audit. */
export function MyCollege() {
  const [me, setMe] = useState<CollegeMe | null>(null);
  const [tab, setTab] = useState<Tab>('courses');
  const [termId, setTermId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    collegeApi
      .me()
      .then((r) => {
        setMe(r.data);
        setTermId(currentTerm(r.data.terms)?._id || '');
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your college record')));
  }, []);

  return (
    <div className={ru.shell}>
      <div className={ru.container}>
        <div>
          <h1 className={ru.title}>My semester</h1>
          {me && (
            <p className={ru.subtitle}>
              {[me.name, me.program?.name, me.semester ? `semester ${me.semester}` : ''].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {error && <p className={ru.alertError}>{error}</p>}
        {me && !me.semester && (
          <p className={ru.alertInfo}>The office has not set your programme and semester yet, so you can’t choose courses. Please ask them to add it to your record.</p>
        )}
        {me && (
          <>
            <div role="tablist" className="flex flex-wrap gap-1">
              {(
                [
                  ['courses', 'Course choice'],
                  ['exams', 'Exams'],
                  ['results', 'Results'],
                  ['audit', 'Degree progress'],
                ] as [Tab, string][]
              ).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            <section className={ru.card}>
              {tab === 'courses' &&
                (me.terms.length ? (
                  <div className="space-y-3">
                    {me.terms.length > 1 && (
                      <label className={`${ru.label} max-w-xs`}>
                        Term
                        <select className={ru.select} value={termId} onChange={(e) => setTermId(e.target.value)}>
                          {me.terms.map((t) => (
                            <option key={t._id} value={t._id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {termId && <CourseChoice key={termId} studentId={me.studentId} termId={termId} />}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No term is set up for course choice yet.</p>
                ))}
              {tab === 'exams' && <MyExams me={me} />}
              {tab === 'results' && <ResultsView studentId={me.studentId} />}
              {tab === 'audit' && <DegreeAudit studentId={me.studentId} />}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function MyExams({ me }: { me: CollegeMe }) {
  const [previews, setPreviews] = useState<Record<string, FormPreview>>({});
  const [ticket, setTicket] = useState<HallTicket | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () =>
    Promise.all(me.exams.map((e) => collegeApi.formPreview(e._id, me.studentId).then((r) => [e._id, r.data] as const).catch(() => null))).then((all) =>
      setPreviews(Object.fromEntries(all.filter(Boolean) as [string, FormPreview][]))
    );
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  if (ticket)
    return (
      <div className="space-y-2">
        <div className="flex justify-between print:hidden">
          <button type="button" className={ru.btnGhost} onClick={() => setTicket(null)}>
            ← Exams
          </button>
          <button type="button" className={ru.btnPrimary} onClick={() => window.print()}>
            Print
          </button>
        </div>
        <HallTicketView ticket={ticket} />
      </div>
    );

  if (!me.exams.length) return <p className="text-sm text-slate-500">No exams yet.</p>;
  return (
    <div className="space-y-3">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {me.exams.map((e) => {
        const p = previews[e._id];
        const form = p?.form;
        // A finished exam this student never took part in, such as one from before they joined.
        if (e.status === 'published' && p && !form) return null;
        return (
          <div key={e._id} className={ru.cardMuted}>
            <p className="font-medium">
              {e.name} <span className="text-xs text-slate-500">({UNI_STATUS_LABEL[e.status]})</span>
            </p>
            {p && (
              <>
                <p className="text-sm text-slate-600">
                  Papers: {p.courses.map((c) => c.courseCode + (c.backlog ? ' (backlog)' : '')).join(', ') || 'none'} · fee {rupees(p.fee)}
                  {p.attendancePercent !== null && ` · attendance ${p.attendancePercent}%`}
                </p>
                {p.shortage && !form && <p className="text-sm text-amber-700">Your attendance is below {p.exam.minAttendance}%. The office will need to condone it before you get a hall ticket.</p>}
                {form ? (
                  <p className="mt-1 text-sm">
                    Form {form.status === 'approved' ? 'approved' : form.status === 'rejected' ? `rejected${form.rejectReason ? `: ${form.rejectReason}` : ''}` : 'sent, waiting for the office'}
                    {form.status === 'submitted' && !form.feePaid && form.fee > 0 ? ' · please pay the exam fee at the office' : ''}
                    {form.status === 'approved' && (
                      <button
                        type="button"
                        className={`${ru.btnSecondary} ml-2`}
                        onClick={async () => {
                          try {
                            setTicket((await collegeApi.hallTicket(form._id)).data);
                          } catch (err) {
                            setError(errorMessage(err, 'Could not open the hall ticket'));
                          }
                        }}
                      >
                        Hall ticket
                      </button>
                    )}
                  </p>
                ) : (
                  e.status === 'forms_open' &&
                  p.courses.length > 0 && (
                    <button
                      type="button"
                      className={`${ru.btnPrimary} mt-1`}
                      onClick={async () => {
                        setError('');
                        try {
                          await collegeApi.submitForm(e._id, me.studentId);
                          setNotice(`Exam form sent for ${e.name}.`);
                          load();
                        } catch (err) {
                          setError(errorMessage(err, 'Could not send the form'));
                        }
                      }}
                    >
                      Fill exam form
                    </button>
                  )
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default MyCollege;
