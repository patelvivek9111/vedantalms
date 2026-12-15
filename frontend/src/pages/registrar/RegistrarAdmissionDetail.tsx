import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import {
  Application,
  Cycle,
  DOCUMENT_LABELS,
  QUOTA_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  Stage,
  admissionsApi,
  applicantName,
} from './admissionsApi';

const DOC_STATUS: Record<string, string> = { pending: 'Pending', received: 'Received', verified: 'Verified', rejected: 'Rejected' };

export function RegistrarAdmissionDetail() {
  const { applicationId = '' } = useParams();
  const [app, setApp] = useState<Application | null>(null);
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [allowed, setAllowed] = useState<Stage[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [section, setSection] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [pendingOverride, setPendingOverride] = useState<{ to: Stage; message: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await admissionsApi.get(applicationId);
      setApp(res.data.application);
      setCycle(res.data.cycle);
      setAllowed(res.data.allowedStages);
      setSection(res.data.application.offer?.section || '');
    } catch (err) {
      setError(errorMessage(err, 'Could not load this application'));
    }
  }, [applicationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(ok);
      await load();
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
      return { code, message: errorMessage(err, 'Could not save') };
    } finally {
      setBusy(false);
    }
    return null;
  };

  const move = async (to: Stage, force = false) => {
    const failed = await run(
      () => admissionsApi.move(applicationId, { to, force, note: force ? 'Override after warning' : undefined, offer: to === 'offered' ? { section } : undefined }),
      `Moved to ${STAGE_LABELS[to]}`
    );
    if (failed && ['SEATS_FULL', 'DOCUMENTS_PENDING'].includes(failed.code || '')) setPendingOverride({ to, message: failed.message });
    else if (failed) setError(failed.message);
    else setPendingOverride(null);
  };

  if (!app) {
    return (
      <div className={ru.page}>
        {error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}
        <Link to="/registrar/admissions" className={ru.link}>
          ← Admissions
        </Link>
      </div>
    );
  }

  const canEnroll = ['offered', 'accepted'].includes(app.stage);

  return (
    <div className={ru.page}>
      <Link to="/registrar/admissions" className={ru.link}>
        ← Admissions
      </Link>
      <div className={ru.cardHead}>
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">{applicantName(app)}</h2>
          <p className={ru.muted}>
            {app.applicationNumber} · {cycle?.name} · Class {app.classLevel} · {QUOTA_LABELS[app.quota] || app.quota} ·{' '}
            {SOURCE_LABELS[app.source] || app.source}
          </p>
        </div>
        <span className={app.stage === 'enrolled' ? ru.pillOk : ru.pill}>{STAGE_LABELS[app.stage]}</span>
      </div>

      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      {pendingOverride && (
        <div className={ru.alertInfo}>
          <p>{pendingOverride.message}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={ru.btnPrimary} disabled={busy} onClick={() => void move(pendingOverride.to, true)}>
              Override and move to {STAGE_LABELS[pendingOverride.to]}
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setPendingOverride(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {app.stage === 'enrolled' && app.studentRecordId ? (
        <div className={ru.alertOk}>
          Enrolled.{' '}
          <Link className={ru.link} to={`/registrar/records/${app.studentRecordId}`}>
            Open the student record
          </Link>
        </div>
      ) : (
        <section className={ru.card} aria-label="Next step">
          <h3 className={ru.sectionTitle}>Next step</h3>
          <div className="flex flex-wrap items-end gap-2">
            {(allowed.includes('offered') || canEnroll) && (
              <label className={`${ru.label} w-28`}>
                Section
                <input className={ru.input} value={section} onChange={(e) => setSection(e.target.value)} />
              </label>
            )}
            {allowed.map((s) => (
              <button
                key={s}
                type="button"
                className={['rejected', 'withdrawn'].includes(s) ? ru.btnDanger : ru.btnSecondary}
                disabled={busy}
                onClick={() => void move(s)}
              >
                {STAGE_LABELS[s]}
              </button>
            ))}
          </div>
          {canEnroll && (
            <form
              className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700"
              onSubmit={async (e) => {
                e.preventDefault();
                const failed = await run(
                  () => admissionsApi.enroll(applicationId, { section, admissionNumber: admissionNumber.trim() || undefined }),
                  'Enrolled. The student record is ready.'
                );
                if (failed) setError(failed.message);
              }}
            >
              <label className={`${ru.label} w-56`}>
                Admission number
                <input
                  className={ru.input}
                  placeholder={`Automatic (${cycle?.admissionNumberPrefix || 'ADM-'}…)`}
                  value={admissionNumber}
                  onChange={(e) => setAdmissionNumber(e.target.value)}
                />
              </label>
              <button type="submit" className={ru.btnPrimary} disabled={busy}>
                Enrol student
              </button>
            </form>
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={ru.card}>
          <h3 className={ru.sectionTitle}>Child and family</h3>
          <FollowUp app={app} busy={busy} onSave={(followUpAt) => void run(() => admissionsApi.update(applicationId, { followUpAt }), 'Follow-up saved')} />
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className={ru.muted}>Date of birth</dt>
            <dd>{app.applicant.dateOfBirth ? new Date(app.applicant.dateOfBirth).toLocaleDateString() : '—'}</dd>
            <dt className={ru.muted}>Previous school</dt>
            <dd>{app.applicant.previousSchool || '—'}</dd>
            <dt className={ru.muted}>Parent or guardian</dt>
            <dd>
              {app.guardian?.name || '—'}
              {app.guardian?.relationship ? ` (${app.guardian.relationship})` : ''}
            </dd>
            <dt className={ru.muted}>Phone</dt>
            <dd>{app.guardian?.phone || '—'}</dd>
            <dt className={ru.muted}>Email</dt>
            <dd>{app.guardian?.email || '—'}</dd>
          </dl>
        </section>

        <section className={ru.card} aria-label="Documents">
          <h3 className={ru.sectionTitle}>Documents</h3>
          <ul className="space-y-2">
            {app.documents.map((d) => (
              <li key={d._id} className="flex items-center justify-between gap-2 text-sm">
                <span>{DOCUMENT_LABELS[d.type] || d.type}</span>
                <select
                  className={`${ru.select} mt-0 w-36`}
                  aria-label={`${DOCUMENT_LABELS[d.type] || d.type} status`}
                  value={d.status}
                  disabled={busy || app.stage === 'enrolled'}
                  onChange={(e) =>
                    void run(() => admissionsApi.setDocument(applicationId, { type: d.type, documentId: d._id, status: e.target.value }), 'Document updated')
                  }
                >
                  {Object.entries(DOC_STATUS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </li>
            ))}
            {!app.documents.length && <li className={ru.muted}>No documents required.</li>}
          </ul>
        </section>

        <TestCard app={app} busy={busy} onSave={(test) => void run(() => admissionsApi.update(applicationId, { test }), 'Test details saved')} />

        <section className={ru.card} aria-label="Notes">
          <h3 className={ru.sectionTitle}>Notes and history</h3>
          <form
            className="mb-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const failed = await run(() => admissionsApi.addNote(applicationId, note), 'Note added');
              if (!failed) setNote('');
            }}
          >
            <input className={ru.input} aria-label="New note" placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className={ru.btnSecondary} disabled={busy || !note.trim()}>
              Add
            </button>
          </form>
          <ul className="space-y-1 text-sm">
            {[
              ...(app.notes || []).map((n) => ({ at: n.at, text: n.text })),
              ...(app.stageHistory || []).map((h) => ({ at: h.at, text: `Moved to ${STAGE_LABELS[h.to as Stage] || h.to}${h.note ? ` (${h.note})` : ''}` })),
            ]
              .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
              .map((item, i) => (
                <li key={i}>
                  <span className={ru.muted}>{new Date(item.at).toLocaleString()}</span> · {item.text}
                </li>
              ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function FollowUp({ app, busy, onSave }: { app: Application; busy: boolean; onSave: (v: string | null) => void }) {
  const [date, setDate] = useState(app.followUpAt ? String(app.followUpAt).slice(0, 10) : '');
  if (['enrolled', 'rejected', 'withdrawn'].includes(app.stage)) return null;
  return (
    <div className="mb-3 flex items-end gap-2">
      <label className={`${ru.label} flex-1`}>
        Follow up on
        <input type="date" className={ru.input} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => onSave(date || null)}>
        Save
      </button>
    </div>
  );
}

function TestCard({ app, busy, onSave }: { app: Application; busy: boolean; onSave: (t: Record<string, unknown>) => void }) {
  const [date, setDate] = useState(app.test?.scheduledAt ? String(app.test.scheduledAt).slice(0, 10) : '');
  const [score, setScore] = useState(app.test?.score != null ? String(app.test.score) : '');
  const [max, setMax] = useState(app.test?.maxScore != null ? String(app.test.maxScore) : '');
  const [remarks, setRemarks] = useState(app.test?.remarks || '');
  return (
    <section className={ru.card} aria-label="Entrance test">
      <h3 className={ru.sectionTitle}>Entrance test or interaction</h3>
      <div className="grid grid-cols-3 gap-2">
        <label className={ru.label}>
          Date
          <input type="date" className={ru.input} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className={ru.label}>
          Score
          <input type="number" className={ru.input} value={score} onChange={(e) => setScore(e.target.value)} />
        </label>
        <label className={ru.label}>
          Out of
          <input type="number" className={ru.input} value={max} onChange={(e) => setMax(e.target.value)} />
        </label>
        <label className={`${ru.label} col-span-3`}>
          Remarks
          <input className={ru.input} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </label>
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          className={ru.btnSecondary}
          disabled={busy || app.stage === 'enrolled'}
          onClick={() =>
            onSave({ scheduledAt: date || null, score: score === '' ? null : Number(score), maxScore: max === '' ? null : Number(max), remarks })
          }
        >
          Save test details
        </button>
      </div>
    </section>
  );
}

export default RegistrarAdmissionDetail;
