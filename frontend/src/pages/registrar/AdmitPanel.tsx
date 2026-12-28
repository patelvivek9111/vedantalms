import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateIn, inr } from '../fees/feesApi';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { AdmitPlan, AdmitStep, Admitted, Application, DOCUMENT_LABELS, admissionsApi } from './admissionsApi';

const hasIn = (status: string) => ['received', 'verified'].includes(status);
const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-ms-line py-4 sm:grid-cols-[200px_1fr] sm:gap-4">
      <div>
        <h4 className="text-[16px] font-semibold text-ms-ink">{title}</h4>
        {hint && <p className="text-[15px] text-ms-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Everything an admission needs, already filled in, on one screen with one button. */
export function AdmitPanel({ app, onAdmitted }: { app: Application; onAdmitted: (result: Admitted) => void }) {
  const [plan, setPlan] = useState<AdmitPlan | null>(null);
  const [section, setSection] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [instalments, setInstalments] = useState<Set<string>>(new Set());
  const [papers, setPapers] = useState<Set<string>>(new Set());
  const [parentApp, setParentApp] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const first = app.applicant.firstName;

  useEffect(() => {
    let cancelled = false;
    admissionsApi
      .admitPlan(app._id)
      .then(({ data }) => {
        if (cancelled) return;
        setPlan(data);
        setSection(data.suggestedSection || app.offer?.section || '');
        setInstalments(new Set(data.feePlans.flatMap((p) => p.instalments.filter((i) => i.suggested).map((i) => i._id))));
        setEmail(data.guardian.email);
        setParentApp(Boolean(data.guardian.email) && !data.guardian.hasParentApp);
      })
      .catch((err) => !cancelled && setError(errorMessage(err, 'Could not load the admission details')));
    return () => {
      cancelled = true;
    };
    // Loaded once for this application, so saving a note elsewhere on the page does not undo choices made here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app._id]);

  const admit = async (force = false) => {
    setBusy(true);
    setError('');
    setWarning('');
    try {
      const res = await admissionsApi.enroll(app._id, {
        section,
        admissionNumber: admissionNumber.trim() || undefined,
        instalmentIds: [...instalments],
        receivedDocuments: [...papers],
        guardianEmail: email.trim(),
        parentApp: parentApp && !plan?.guardian.hasParentApp,
        force: force || undefined,
      });
      onAdmitted(res.data);
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code || '';
      const message = errorMessage(err, 'Could not admit the child');
      if (['SEATS_FULL', 'DOCUMENTS_PENDING'].includes(code)) setWarning(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  if (!plan) return <section className={ru.card}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</section>;

  const all = plan.feePlans.flatMap((p) => p.instalments);
  const total = all.filter((i) => instalments.has(i._id)).reduce((a, i) => a + i.amount, 0);
  const missing = app.documents.filter((d) => !hasIn(d.status));
  const inHand = app.documents.length - missing.length;

  return (
    <form
      className={ru.card}
      aria-label={`Admit ${first}`}
      onSubmit={(e) => {
        e.preventDefault();
        void admit();
      }}
    >
      <h3 className="text-[21px] font-semibold text-ms-ink">Admit {first}</h3>
      <p className={`${ru.muted} mb-4`}>Check these and press one button. Everything is set up together.</p>

      <Row title="Class" hint={plan.sections[0]?.academicYear || plan.academicYear}>
        {plan.sections.length ? (
          <select className={`${ru.select} !mt-0 sm:max-w-md`} aria-label="Class" value={section} onChange={(e) => setSection(e.target.value)}>
            {plan.sections.map((c) => (
              <option key={c.section} value={c.section}>
                {c.label} ({c.studentCount}
                {c.capacity ? ` of ${c.capacity}` : ''} students)
              </option>
            ))}
          </select>
        ) : (
          <>
            <label className={ru.label}>
              Section (optional)
              <input className={`${ru.input} sm:max-w-[160px]`} value={section} onChange={(e) => setSection(e.target.value)} />
            </label>
            <p className="mt-1.5 text-[15px] text-ms-muted">
              No sections are set up for class {app.classLevel} yet, so {first} will not be on a class register until you add one in the timetable.
            </p>
          </>
        )}
        {plan.seatsLeft !== null && plan.seatsLeft <= 0 && <p className="mt-1.5 text-[15px] text-amber-900">No seats are left in this class.</p>}
      </Row>

      <Row title="Admission number" hint="Next in the register">
        <input
          className={`${ru.input} !mt-0 sm:max-w-[240px]`}
          aria-label="Admission number"
          placeholder={plan.admissionNumber || 'Automatic'}
          value={admissionNumber}
          onChange={(e) => setAdmissionNumber(e.target.value)}
        />
        <p className="mt-1.5 text-[15px] text-ms-muted">Leave empty to use this number.</p>
      </Row>

      <Row title="Fee bill" hint={all.length ? `Total ${inr(total)}` : undefined}>
        {plan.feePlans.map((p) => (
          <fieldset key={p._id} className="mb-2">
            <legend className="mb-1 text-[16px] text-ms-ink">{p.name}</legend>
            {p.instalments.map((i) => (
              <label key={i._id} className="flex min-h-[40px] items-center gap-2.5 text-[16px] text-ms-ink">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={instalments.has(i._id)} onChange={() => setInstalments((s) => toggled(s, i._id))} />
                <span className="flex-1">
                  {i.label} <span className="text-ms-muted">due {dateIn(i.dueDate)}</span>
                </span>
                <span className="tabular-nums">{inr(i.amount)}</span>
              </label>
            ))}
          </fieldset>
        ))}
        {all.length ? (
          <p className="text-[15px] text-ms-muted">
            {app.quota === 'rte' ? 'This is an RTE seat, so no fees are ticked.' : `Bills due long before ${first} joined are left out.`} Tick one to add it.
          </p>
        ) : (
          <p className={ru.muted}>
            No fee plan is in use for class {app.classLevel} in {plan.academicYear}, so no bill is made now. It is added when the accountant applies one.
          </p>
        )}
      </Row>

      <Row title="Papers" hint={app.documents.length ? `${inHand + papers.size} of ${app.documents.length} in` : undefined}>
        {missing.map((d) => (
          <label key={d._id} className="flex min-h-[40px] items-center gap-2.5 text-[16px] text-ms-ink">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={papers.has(d._id)} onChange={() => setPapers((s) => toggled(s, d._id))} />
            {DOCUMENT_LABELS[d.type] || d.type} received
          </label>
        ))}
        <p className="text-[15px] text-ms-muted">
          {!app.documents.length
            ? 'No papers were asked for.'
            : missing.length
              ? 'All papers are listed on the student record. Any still missing stay marked as pending there.'
              : `All papers are in and are listed on the student record.`}
        </p>
      </Row>

      <Row title="Parent app" hint={plan.guardian.name || undefined}>
        {!plan.guardian.name ? (
          <p className={ru.muted}>No parent is on this application. Add one on the student record later.</p>
        ) : plan.guardian.hasParentApp ? (
          <p className={ru.muted}>Already uses the parent app. {first} will show there too.</p>
        ) : (
          <>
            <label className="flex min-h-[40px] items-center gap-2.5 text-[16px] text-ms-ink">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={parentApp} onChange={(e) => setParentApp(e.target.checked)} />
              Email a link to set up the parent app
            </label>
            {parentApp && (
              <input
                type="email"
                required
                className={`${ru.input} sm:max-w-md`}
                aria-label="Parent’s email"
                placeholder="Parent’s email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </>
        )}
      </Row>

      {error && <div className={`${ru.alertError} mb-3`}>{error}</div>}
      {warning && (
        <div className={`${ru.alertInfo} mb-3`} role="alert">
          <p>{warning}</p>
          <button type="button" className={`${ru.btnSecondary} mt-2`} disabled={busy} onClick={() => void admit(true)}>
            Admit anyway
          </button>
        </div>
      )}
      <div className="border-t border-ms-line pt-4">
        <button type="submit" className={ru.btnPrimary} disabled={busy}>
          {busy ? 'Admitting…' : `Admit ${first}`}
        </button>
      </div>
    </form>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function stepText(s: AdmitStep) {
  if (s.key === 'guardian') return s.ok ? `${s.name} added as parent or guardian` : 'The parent was not added';
  if (s.key === 'papers') return s.ok ? `${plural(s.count || 0, 'paper')} listed on the student record` : 'The papers were not copied to the student record';
  if (s.key === 'fees') {
    if (!s.ok) return 'The fee bills were not made';
    return s.bills ? `${plural(s.bills, 'fee bill')} made, ${inr(s.total)} in all` : 'No fee bill made';
  }
  if (!s.ok) return 'The parent app was not set up';
  return s.inviteUrl ? `Set-up link for the parent app sent to ${s.email}` : `${s.email} already has a parent login and now sees this child`;
}

/** What was set up, and anything that still has to be done by hand. */
export function AdmitResult({ name, result }: { name: string; result: Admitted }) {
  const { student, steps } = result;
  const invite = steps.find((s) => s.inviteUrl)?.inviteUrl;
  const failed = steps.some((s) => !s.ok);
  const place = [student.classLevel, student.section].filter(Boolean).join('-');
  return (
    <section className={ru.card} aria-label="Admitted" role="status">
      <h3 className="text-[21px] font-semibold text-ms-ink">{name} is admitted</h3>
      <ul className="my-3 space-y-1.5 text-[16px] text-ms-ink">
        <li>
          ✓ Class {place}, admission number {student.admissionNumber}
        </li>
        {steps.map((s) => (
          <li key={s.key} className={s.ok ? '' : 'text-red-700'}>
            {s.ok ? '✓' : '✕'} {stepText(s)}
            {!s.ok && s.message ? `: ${s.message}` : ''}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="mb-3 text-[16px] text-ms-ink">
          {steps.some((s) => !s.ok && s.key === 'fees') ? 'Ask the accountant to apply the fee plan again. ' : ''}
          {steps.some((s) => !s.ok && s.key !== 'fees') ? 'You can finish the rest on the student record.' : ''}
        </p>
      )}
      {invite && (
        <p className="mb-3 break-all text-[15px] text-ms-muted">
          You can also send this link on WhatsApp. It works for 7 days: <code>{invite}</code>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link className={ru.btnPrimary} to={`/registrar/records/${student._id}`}>
          Open the student record
        </Link>
        <Link className={ru.btnSecondary} to="/registrar/admissions">
          Next application
        </Link>
      </div>
    </section>
  );
}
