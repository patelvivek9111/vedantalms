import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import {
  Application,
  Cycle,
  PIPELINE,
  QUOTA_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  Seat,
  SeatRow,
  Stage,
  admissionsApi,
  applicantName,
} from './admissionsApi';

const NEW_ENQUIRY = { firstName: '', lastName: '', dateOfBirth: '', classLevel: '', quota: 'general', source: 'walk_in', guardianName: '', phone: '', relationship: 'mother' };

export function RegistrarAdmissions() {
  const navigate = useNavigate();
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [cycleId, setCycleId] = useState('');
  const [seats, setSeats] = useState<SeatRow[]>([]);
  const [rows, setRows] = useState<Application[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [stage, setStage] = useState<string>('');
  const [dueOnly, setDueOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<'none' | 'enquiry' | 'cycle'>('none');
  const [enquiry, setEnquiry] = useState(NEW_ENQUIRY);
  const [busy, setBusy] = useState(false);

  const loadCycles = useCallback(async () => {
    try {
      const res = await admissionsApi.cycles();
      setCycles(res.data);
      setCycleId((cur) => cur || res.data.find((c) => c.isOpen)?._id || res.data[0]?._id || '');
      if (!res.data.length) setPanel('cycle');
    } catch (err) {
      setError(errorMessage(err, 'Could not load admission cycles'));
    }
  }, []);

  const loadApps = useCallback(async () => {
    if (!cycleId) return;
    try {
      const [list, matrix] = await Promise.all([
        admissionsApi.list({
          cycleId,
          stage: stage || undefined,
          search: search.trim() || undefined,
          followUpDue: dueOnly ? 'true' : undefined,
          limit: 100,
        }),
        admissionsApi.seats(cycleId),
      ]);
      setRows(list.data);
      setCounts(list.stageCounts || {});
      setSeats(matrix.data.seats);
    } catch (err) {
      setError(errorMessage(err, 'Could not load applications'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycleId, stage, dueOnly]);

  useEffect(() => {
    void loadCycles();
  }, [loadCycles]);
  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const createEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await admissionsApi.create({
        cycleId,
        classLevel: enquiry.classLevel,
        quota: enquiry.quota,
        source: enquiry.source,
        applicant: { firstName: enquiry.firstName, lastName: enquiry.lastName, dateOfBirth: enquiry.dateOfBirth || null },
        guardian: { name: enquiry.guardianName, phone: enquiry.phone, relationship: enquiry.relationship },
      });
      setEnquiry(NEW_ENQUIRY);
      setPanel('none');
      navigate(`/registrar/admissions/${res.data._id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the enquiry'));
    } finally {
      setBusy(false);
    }
  };

  const cycle = cycles.find((c) => c._id === cycleId);
  const totalCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const field = (key: keyof typeof NEW_ENQUIRY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={ru.label}>
      {label}
      <input className={ru.input} value={enquiry[key]} onChange={(e) => setEnquiry((q) => ({ ...q, [key]: e.target.value }))} {...props} />
    </label>
  );
  const pick = (key: keyof typeof NEW_ENQUIRY, label: string, options: Record<string, string>) => (
    <label className={ru.label}>
      {label}
      <select className={ru.select} value={enquiry[key]} onChange={(e) => setEnquiry((q) => ({ ...q, [key]: e.target.value }))}>
        {Object.entries(options).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className={ru.page}>
      <div className={ru.headerRow}>
        <div>
          <h2 className={ru.title}>Admissions</h2>
          <p className={ru.subtitle}>Enquiries, applications, offers and enrolment for each intake.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {cycles.length > 0 && (
            <label className={ru.label}>
              Intake
              <select className={ru.select} value={cycleId} onChange={(e) => setCycleId(e.target.value)} aria-label="Intake">
                {cycles.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                    {c.isOpen ? '' : ' (closed)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className={ru.btnSecondary} onClick={() => setPanel(panel === 'cycle' ? 'none' : 'cycle')}>
            {panel === 'cycle' ? 'Close' : cycle ? 'Edit intake' : 'New intake'}
          </button>
          {cycle?.isOpen && (
            <button type="button" className={ru.btnPrimary} onClick={() => setPanel(panel === 'enquiry' ? 'none' : 'enquiry')}>
              {panel === 'enquiry' ? 'Cancel' : 'New enquiry'}
            </button>
          )}
        </div>
      </div>

      {error && <div className={ru.alertError}>{error}</div>}

      {panel === 'cycle' && (
        <CycleEditor
          cycle={cycle}
          onSaved={async (saved) => {
            setPanel('none');
            await loadCycles();
            setCycleId(saved._id);
            await loadApps();
          }}
          onNew={() => setCycleId('')}
        />
      )}

      {panel === 'enquiry' && (
        <form onSubmit={createEnquiry} className={`${ru.card} grid gap-3 sm:grid-cols-3`} aria-label="New enquiry">
          {field('firstName', 'Child first name', { required: true })}
          {field('lastName', 'Child last name')}
          {field('dateOfBirth', 'Date of birth', { type: 'date' })}
          {field('classLevel', 'Class applying for', { required: true, placeholder: 'e.g. 1 or Nursery' })}
          {pick('quota', 'Quota', QUOTA_LABELS)}
          {pick('source', 'How they heard', SOURCE_LABELS)}
          {field('guardianName', 'Parent or guardian name')}
          {field('phone', 'Phone', { type: 'tel' })}
          {pick('relationship', 'Relationship', { mother: 'Mother', father: 'Father', guardian: 'Guardian', grandparent: 'Grandparent', relative: 'Relative', other: 'Other' })}
          <div className="sm:col-span-3 flex justify-end">
            <button type="submit" className={ru.btnPrimary} disabled={busy}>
              Save enquiry
            </button>
          </div>
        </form>
      )}

      {seats.length > 0 && (
        <section className={ru.card} aria-label="Seats">
          <h3 className={ru.sectionTitle}>Seats</h3>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {seats.map((s) => (
              <div key={`${s.classLevel}-${s.quota}`} className={ru.cardMuted}>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-100">
                  Class {s.classLevel} · {QUOTA_LABELS[s.quota] || s.quota}
                </div>
                <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                  {s.taken} of {s.capacity} taken · {s.pipeline} in progress
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded bg-gray-200 dark:bg-gray-700">
                  <div
                    className={s.taken >= s.capacity ? 'h-full bg-amber-500' : 'h-full bg-blue-600'}
                    style={{ width: `${s.capacity ? Math.min(100, (s.taken / s.capacity) * 100) : 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {cycleId && (
        <>
          <div className={ru.tabRow} role="tablist" aria-label="Stage">
            <button type="button" className={stage === '' ? ru.tabActive : ru.tab} onClick={() => setStage('')}>
              All {totalCount ? `(${totalCount})` : ''}
            </button>
            {[...PIPELINE, 'waitlisted' as Stage, 'rejected' as Stage, 'withdrawn' as Stage].map((s) => (
              <button key={s} type="button" className={stage === s ? ru.tabActive : ru.tab} onClick={() => setStage(s)}>
                {STAGE_LABELS[s]} {counts[s] ? `(${counts[s]})` : ''}
              </button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void loadApps();
            }}
          >
            <input
              className={ru.input}
              placeholder="Search by child, parent, phone or application number"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search applications"
            />
            <button type="submit" className={ru.btnSecondary}>
              Search
            </button>
            <label className="flex shrink-0 items-center gap-1.5 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />
              Follow-ups due
            </label>
          </form>
          <ul className={ru.list}>
            {rows.map((a) => (
              <li key={a._id} className={`${ru.listItem} flex items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <Link to={`/registrar/admissions/${a._id}`} className="font-medium text-ms-ink underline-offset-4 hover:underline">
                    {applicantName(a)}
                  </Link>
                  <div className={ru.muted}>
                    {a.applicationNumber} · Class {a.classLevel} · {QUOTA_LABELS[a.quota] || a.quota}
                    {a.guardian?.phone ? ` · ${a.guardian.phone}` : ''}
                    {a.followUpAt && !['enrolled', 'rejected', 'withdrawn'].includes(a.stage)
                      ? ` · follow up ${new Date(a.followUpAt).toLocaleDateString()}`
                      : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className={a.stage === 'enrolled' ? ru.pillOk : ['rejected', 'withdrawn'].includes(a.stage) ? ru.pillOff : ru.pill}>
                    {STAGE_LABELS[a.stage]}
                  </span>
                  <Link className={ru.link} to={`/registrar/admissions/${a._id}`}>
                    Open
                  </Link>
                </div>
              </li>
            ))}
            {!rows.length && <li className={ru.empty}>No applications here yet.</li>}
          </ul>
        </>
      )}
    </div>
  );
}

function CycleEditor({ cycle, onSaved, onNew }: { cycle?: Cycle; onSaved: (c: Cycle) => void; onNew: () => void }) {
  const [name, setName] = useState(cycle?.name || '');
  const [isOpen, setIsOpen] = useState(cycle?.isOpen ?? true);
  const [appPrefix, setAppPrefix] = useState(cycle?.applicationPrefix || 'APP-');
  const [admPrefix, setAdmPrefix] = useState(cycle?.admissionNumberPrefix || '');
  const [seats, setSeats] = useState<Seat[]>(cycle?.seats || []);
  const [publicForm, setPublicForm] = useState(Boolean(cycle?.publicFormEnabled));
  const [intro, setIntro] = useState(cycle?.publicFormIntro || '');
  const [error, setError] = useState('');
  const publicLink = cycle?.publicToken ? `${window.location.origin}/apply/${cycle.publicToken}` : '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const body = {
      name,
      isOpen,
      applicationPrefix: appPrefix,
      admissionNumberPrefix: admPrefix,
      publicFormEnabled: publicForm,
      publicFormIntro: intro,
      seats: seats.filter((s) => s.classLevel.trim()).map((s) => ({ ...s, capacity: Number(s.capacity) || 0 })),
    };
    try {
      const res = cycle ? await admissionsApi.updateCycle(cycle._id, body) : await admissionsApi.createCycle(body);
      onSaved(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the intake'));
    }
  };

  const setSeat = (i: number, patch: Partial<Seat>) => setSeats((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <form onSubmit={save} className={`${ru.card} space-y-3`} aria-label="Intake">
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>{cycle ? `Edit ${cycle.name}` : 'New intake'}</h3>
        {cycle && (
          <button type="button" className={ru.cardAction} onClick={onNew}>
            Start a different intake
          </button>
        )}
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={ru.label}>
          Name
          <input className={ru.input} value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. 2027-28" />
        </label>
        <label className={ru.label}>
          Application number prefix
          <input className={ru.input} value={appPrefix} onChange={(e) => setAppPrefix(e.target.value)} />
        </label>
        <label className={ru.label}>
          Admission number prefix
          <input className={ru.input} value={admPrefix} onChange={(e) => setAdmPrefix(e.target.value)} placeholder="e.g. 2027/" />
        </label>
        <label className="mt-6 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
          Open for enquiries
        </label>
      </div>
      <div className={ru.cardMuted}>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-100">
          <input type="checkbox" checked={publicForm} onChange={(e) => setPublicForm(e.target.checked)} />
          Online application form
        </label>
        <p className={`${ru.muted} mt-1`}>Families apply from a link you share on your website or WhatsApp. Applications arrive here as Applied.</p>
        {publicForm && (
          <>
            <label className={`${ru.label} mt-2`}>
              Message at the top of the form
              <textarea className={`${ru.input} min-h-[60px]`} value={intro} onChange={(e) => setIntro(e.target.value)} />
            </label>
            {publicLink ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <code className="break-all rounded bg-white px-2 py-1 dark:bg-gray-900">{publicLink}</code>
                <button type="button" className={ru.btnGhost} onClick={() => void navigator.clipboard?.writeText(publicLink)}>
                  Copy link
                </button>
                {cycle && (
                  <button
                    type="button"
                    className={ru.btnGhost}
                    onClick={async () => {
                      const res = await admissionsApi.updateCycle(cycle._id, { regeneratePublicLink: true });
                      onSaved(res.data);
                    }}
                  >
                    Replace link
                  </button>
                )}
              </div>
            ) : (
              <p className={`${ru.muted} mt-2`}>Save to get the link.</p>
            )}
          </>
        )}
      </div>
      <div>
        <div className={ru.sectionTitle}>Seats per class and quota</div>
        <p className={`${ru.muted} mb-2`}>RTE schools reserve at least 25% of entry-class seats for the RTE quota.</p>
        <div className="space-y-2">
          {seats.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className={`${ru.field} w-28`} aria-label="Class" placeholder="Class" value={s.classLevel} onChange={(e) => setSeat(i, { classLevel: e.target.value })} />
              <select className={`${ru.field} w-40`} aria-label="Quota" value={s.quota} onChange={(e) => setSeat(i, { quota: e.target.value })}>
                {Object.entries(QUOTA_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <input
                className={`${ru.field} w-24`}
                aria-label="Seats"
                type="number"
                min={0}
                value={s.capacity}
                onChange={(e) => setSeat(i, { capacity: Number(e.target.value) })}
              />
              <button type="button" className={ru.btnGhost} onClick={() => setSeats((list) => list.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <button type="button" className={`${ru.btnSecondary} mt-2`} onClick={() => setSeats((l) => [...l, { classLevel: '', quota: 'general', capacity: 40 }])}>
          Add seats
        </button>
      </div>
      <div className="flex justify-end">
        <button type="submit" className={ru.btnPrimary}>
          Save intake
        </button>
      </div>
    </form>
  );
}

export default RegistrarAdmissions;
