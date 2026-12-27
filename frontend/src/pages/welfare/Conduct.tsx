import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { X } from 'lucide-react';
import BaseModal from '../../components/common/BaseModal';
import { errorMessage } from '../registrar/sisPeopleApi';
import {
  ACTION_TEXT,
  Access,
  CATEGORY_TEXT,
  CONCERN_CATEGORIES,
  Incident,
  MERIT_CATEGORIES,
  MiniStudent,
  SEVERITY_TEXT,
  classLabel,
  studentName,
  welfareApi,
  when,
} from '../registrar/welfareApi';
import { AttachmentCount, AttachmentList, AttachmentPicker } from './Attachments';
import { StudentPicker } from './StudentPicker';
import { CheckOnPanel } from './EarlyWarning';
import { Mark, useUi } from './welfareUi';

type Filter = 'all' | 'open' | 'closed' | 'merit';

const FILTERS: { id: Filter; label: string; empty: string; matches: (i: Incident) => boolean }[] = [
  { id: 'all', label: 'All', empty: 'No conduct records yet', matches: () => true },
  { id: 'open', label: 'Open concerns', empty: 'No open concerns', matches: (i) => i.kind !== 'merit' && i.status === 'open' },
  { id: 'closed', label: 'Closed concerns', empty: 'No closed concerns', matches: (i) => i.kind !== 'merit' && i.status !== 'open' },
  { id: 'merit', label: 'Merits', empty: 'No merits yet', matches: (i) => i.kind === 'merit' },
];

const matchesText = (incident: Incident, text: string) =>
  [
    ...incident.students.flatMap((student) => [studentName(student), classLabel(student)]),
    CATEGORY_TEXT[incident.category],
    incident.description,
  ].some((value) => value?.toLowerCase().includes(text));

const heading = (i: Incident) =>
  `${i.kind === 'merit' ? 'Merit' : `${SEVERITY_TEXT[i.severity]} concern`}: ${CATEGORY_TEXT[i.category] || i.category}`;
const tone = (i: Incident) => (i.kind === 'merit' ? 'good' : i.severity === 'serious' ? 'high' : i.severity === 'major' ? 'medium' : 'low');
const students = (i: Incident) => i.students.map((student) => [studentName(student), classLabel(student)].filter(Boolean).join(', ')).join('; ');
const reported = (i: Incident) => [when(i.date), i.reportedByName && `by ${i.reportedByName}`, i.place].filter(Boolean).join(', ');
const statusText = (i: Incident) => (i.status === 'open' ? 'Open' : `Closed${i.resolvedByName ? ` by ${i.resolvedByName}` : ''}`);
const actionText = (i: Incident) =>
  `${ACTION_TEXT[i.action] || i.action}${i.action === 'suspension' && i.suspensionDays ? ` for ${i.suspensionDays} day${i.suspensionDays === 1 ? '' : 's'}` : ''}`;

const isSerious = (i: Incident) => i.kind !== 'merit' && i.severity === 'serious';
/** Only serious concerns get an action from the Office, so the others say nothing until there is one. */
const showsAction = (i: Incident) => isSerious(i) || i.action !== 'none';

const waitingForParent = (incident: Incident) => (incident.parents ?? []).some((parent) => parent.state === 'waiting');

const PARENT_STATE = { acknowledged: 'Acknowledged', waiting: 'Waiting for parent', no_account: 'No parent account' };
/** Nobody is waiting any more once a report is closed. */
const parentState = (incident: Incident, state: keyof typeof PARENT_STATE) =>
  state === 'waiting' && incident.status !== 'open' ? 'Not acknowledged by parent' : PARENT_STATE[state];

/** Where the parents stand, in a line or two. */
function parentLines(incident: Incident): string[] {
  if (!incident.shareWithParent) return ['Not shared with parents'];
  const parents = incident.parents ?? [];
  if (parents.length === 1) {
    const [parent] = parents;
    if (parent.state === 'acknowledged') return [`Parent acknowledged, ${when(parent.at)}`];
    return [parentState(incident, parent.state)];
  }
  const count = (state: string) => parents.filter((parent) => parent.state === state).length;
  return [
    parents.length > 0 && `${count('acknowledged')} of ${parents.length} parents acknowledged`,
    count('no_account') > 0 && `${count('no_account')} without a parent account`,
  ].filter((line): line is string => Boolean(line));
}

type ConductProps = {
  access: Access;
  /** Teachers also see the students flagged for a check-in beside the list. */
  standalone: boolean;
  reporting: boolean;
  onReportingChange: (open: boolean) => void;
  onShowWarnings: () => void;
};

export function ConductTab({ access, standalone, reporting, onReportingChange, onShowWarnings }: ConductProps) {
  const ui = useUi();
  const [list, setList] = useState<Incident[] | null>(null);
  const [filter, setFilter] = useState<Filter>(access.office ? 'open' : 'all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [viewing, setViewing] = useState<{ id: string; open: boolean }>({ id: '', open: false });

  const load = useCallback(() => {
    // Asked for separately so old open concerns aren't pushed out by the list limit.
    Promise.all(['open', 'resolved'].map((status) => welfareApi.incidents({ status, limit: 500 })))
      .then((answers) => {
        const byId = new Map(answers.flatMap((answer) => answer.data).map((incident) => [incident._id, incident]));
        setList([...byId.values()].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load conduct records')));
  }, []);
  useEffect(load, [load]);

  const retry = () => {
    setError('');
    load();
  };

  const text = search.trim().toLowerCase();
  const found = (list ?? []).filter((incident) => !text || matchesText(incident, text));
  const chosen = FILTERS.find((option) => option.id === filter)!;
  const shown = found.filter(chosen.matches);
  // The Office gets serious concerns only, so Merits shows up just for merits it gave itself.
  const filters = FILTERS.filter(({ id, matches }) => id !== 'merit' || !access.office || (list ?? []).some(matches));

  return (
    <div className={standalone ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]' : ''}>
      <section aria-label="Conduct records" className="min-w-0 space-y-4">
        {error && (
          <div role="alert" className={`${ui.alertError} flex flex-wrap items-center justify-between gap-3`}>
            {error}
            {!list && (
              <button type="button" onClick={retry} className="font-semibold underline underline-offset-4">
                Try again
              </button>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className={ui.alertOk}>
            {notice}
          </p>
        )}

        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div role="group" aria-label="Show" className="-mx-1 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none]">
            {filters.map(({ id, label, matches }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={filter === id ? ui.filterActive : ui.filter}
              >
                {label}
                {list && <span className="ml-1.5 font-normal tabular-nums">{found.filter(matches).length}</span>}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="Search conduct records"
            placeholder="Search by student or class"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${ui.input} !mt-0 xl:max-w-[260px]`}
          />
        </div>

        {list && shown.length > 0 && (
          <ul className={`${ui.sheet} ${ui.divide}`}>
            {shown.map((incident) => (
              <IncidentRow
                key={incident._id}
                incident={incident}
                access={access}
                onOpen={() => setViewing({ id: incident._id, open: true })}
                onChange={load}
                onError={setError}
              />
            ))}
          </ul>
        )}
        {list && shown.length === 0 && (
          <div className={`${ui.sheet} px-6 py-14 text-center`}>
            <p className={ui.name}>{text ? 'No records match' : chosen.empty}</p>
            <p className={`${ui.meta} mt-1`}>
              {text
                ? 'Try another name or class.'
                : access.office
                  ? 'Serious concerns from teachers show up here.'
                  : 'Use "Report or praise" to add one.'}
            </p>
          </div>
        )}
        {!list && !error && (
          <p role="status" className={`${ui.sheet} ${ui.meta} px-6 py-14 text-center`}>
            Loading…
          </p>
        )}
      </section>

      {standalone && <CheckOnPanel onShowAll={onShowWarnings} />}

      <IncidentDialog
        incident={list?.find((incident) => incident._id === viewing.id)}
        open={viewing.open}
        standalone={standalone}
        onClose={() => setViewing((now) => ({ ...now, open: false }))}
      />

      <ReportDialog
        open={reporting}
        standalone={standalone}
        onClose={() => onReportingChange(false)}
        onSaved={(kind) => {
          onReportingChange(false);
          setNotice(kind === 'merit' ? 'Merit recorded.' : 'Incident reported.');
          load();
        }}
      />
    </div>
  );
}

function IncidentRow({
  incident: i,
  access,
  onOpen,
  onChange,
  onError,
}: {
  incident: Incident;
  access: Access;
  onOpen: () => void;
  onChange: () => void;
  onError: (message: string) => void;
}) {
  const ui = useUi();
  const [action, setAction] = useState(i.action);
  const [note, setNote] = useState(i.actionNote || '');
  const [days, setDays] = useState(String(i.suspensionDays || 0));
  const [overriding, setOverriding] = useState(false);
  const [reason, setReason] = useState('');
  const merit = i.kind === 'merit';

  const save = async (extra: Record<string, unknown> = {}) => {
    onError('');
    try {
      const body: Record<string, unknown> = { action, actionNote: note, ...extra };
      if (action === 'suspension') body.suspensionDays = Number(days) || 0;
      await welfareApi.updateIncident(i._id, body);
      onChange();
    } catch (err) {
      onError(errorMessage(err, 'Could not update'));
    }
  };

  const closeHint = waitingForParent(i)
    ? 'This closes once the parent acknowledges it and an action is saved.'
    : action === 'none'
      ? 'Choose an action to close a serious concern.'
      : '';

  /** The reporter's own steps: only the one change, nothing the Office decides. */
  const update = async (body: Record<string, unknown>) => {
    onError('');
    try {
      await welfareApi.updateIncident(i._id, body);
      onChange();
    } catch (err) {
      onError(errorMessage(err, 'Could not update'));
    }
  };

  return (
    <li>
      <div className={`${ui.row} ${ui.rowHover} relative grid gap-x-8 gap-y-3 sm:grid-cols-[minmax(0,1fr)_180px]`}>
        <div className="min-w-0">
          {/* The button covers the whole row, so a click anywhere opens the report. */}
          <button type="button" aria-haspopup="dialog" onClick={onOpen} className={`${ui.name} block !min-h-0 w-full break-words !p-0 text-left after:absolute after:inset-0`}>
            {students(i)}
          </button>
          <p className={`${ui.text} mt-0.5 flex items-center gap-2`}>
            <Mark tone={tone(i)} />
            <span>{heading(i)}</span>
          </p>
          <p className={`${ui.text} mt-2 line-clamp-2 break-words`}>{i.description}</p>
          <p className={`${ui.meta} mt-2 flex flex-wrap items-center gap-x-4 gap-y-1`}>
            <span>{reported(i)}</span>
            <AttachmentCount files={i.attachments} />
          </p>
        </div>
        <div className={`${ui.meta} sm:text-right`}>
          {!merit && (
            <>
              <p className={ui.text}>{statusText(i)}</p>
              {showsAction(i) && <p>{actionText(i)}</p>}
              {i.actionNote && <p className="line-clamp-2 break-words">{i.actionNote}</p>}
            </>
          )}
          {parentLines(i).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>

      {access.office && isSerious(i) && i.status === 'open' && (
        <div className="flex flex-wrap items-end gap-2 px-4 pb-4">
          <label className={ui.label}>
            Action
            <select aria-label={`Action for ${i._id}`} className={ui.select} value={action} onChange={(e) => setAction(e.target.value)}>
              {Object.entries(ACTION_TEXT)
                .filter(([k]) => k !== 'suspension' || access.admin || i.action === 'suspension')
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          {action === 'suspension' && (
            <label className={ui.label}>
              Days
              <input aria-label="Suspension days" className={`${ui.input} w-20`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
            </label>
          )}
          <label className={`${ui.label} min-w-[12rem] flex-1`}>
            Note
            <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className={ui.btnSecondary} onClick={() => save()}>
            Save
          </button>
          <button type="button" className={ui.btnPrimary} disabled={Boolean(closeHint)} onClick={() => save({ status: 'resolved' })}>
            Close
          </button>
          {closeHint && <p className={`${ui.meta} w-full`}>{closeHint}</p>}
          {access.admin && waitingForParent(i) && !overriding && (
            <button type="button" className={ui.btnGhost} onClick={() => setOverriding(true)}>
              Close without parent
            </button>
          )}
          {access.admin && waitingForParent(i) && overriding && (
            <div className="w-full space-y-3">
              <label className={ui.label}>
                Reason for closing without the parent
                <textarea className={ui.textarea} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <p className={ui.meta}>
                {action === 'none' ? 'Choose an action above first. ' : ''}Staff who can open this report see the reason. Parents don't.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={ui.btnPrimary}
                  disabled={action === 'none' || !reason.trim()}
                  onClick={() => save({ status: 'resolved', closeReason: reason.trim() })}
                >
                  Close concern
                </button>
                <button type="button" className={ui.btnGhost} onClick={() => setOverriding(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {(i.canShare || i.canClose) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-4 sm:px-5">
          {i.canShare && (
            <button type="button" className={ui.btnSecondary} onClick={() => void update({ shareWithParent: true })}>
              Send to parents
            </button>
          )}
          {i.canClose && (
            <>
              <button type="button" className={ui.btnSecondary} onClick={() => void update({ status: 'resolved' })}>
                Close concern
              </button>
              <span className={ui.meta}>There is no parent account to wait for, so you can close this.</span>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** The whole report on one page: full text, files, and where it stands. */
function IncidentDialog({ incident: i, open, standalone, onClose }: { incident?: Incident; open: boolean; standalone: boolean; onClose: () => void }) {
  const ui = useUi();
  if (!i) return null;
  const facts: [string, React.ReactNode][] = [];
  if (i.kind !== 'merit') facts.push(['Status', statusText(i)]);
  if (showsAction(i)) facts.push(['Action', actionText(i)]);
  if (i.actionNote) facts.push(['Note', i.actionNote]);
  if (i.closeReason) facts.push(['Closed without parent', i.closeReason]);
  facts.push([
    'Parents',
    i.shareWithParent && (i.parents?.length ?? 0) > 1 ? (
      <ul className="space-y-1">
        {i.parents!.map((parent) => (
          <li key={parent.studentId}>
            {studentName(i.students.find((student) => student._id === parent.studentId)) || 'Student'}: {parentState(i, parent.state)}
            {parent.at ? `, ${when(parent.at)}` : ''}
          </li>
        ))}
      </ul>
    ) : (
      parentLines(i).join(', ')
    ),
  ]);

  return (
    <BaseModal
      isOpen={open}
      onClose={onClose}
      title={heading(i)}
      size="xl"
      ariaLabelledBy="incident-title"
      overlayClassName={standalone ? 'ms-theme ms-app' : ''}
      className={standalone ? '!max-w-2xl !bg-ms-page' : '!max-w-2xl'}
      headerClassName={standalone ? '!border-ms-line' : ''}
      enableSwipeToDismiss={false}
    >
      <div className="space-y-6">
        <div>
          <p className={`${ui.name} break-words`}>{students(i)}</p>
          <p className={`${ui.meta} mt-1`}>{reported(i)}</p>
        </div>
        <p className={`${ui.text} whitespace-pre-line break-words !leading-relaxed`}>{i.description}</p>
        <AttachmentList files={i.attachments} pathFor={(file) => welfareApi.filePath(i._id, file.fileAssetId)} />
        <dl className={`${ui.cardMuted} grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2`}>
          {facts.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className={ui.meta}>{label}</dt>
              <dd className={`${ui.text} whitespace-pre-line break-words`}>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
    </BaseModal>
  );
}

const DETAILS_MAX = 4000;

const blankReport = () => ({
  kind: 'concern' as Incident['kind'],
  category: 'misconduct',
  severity: 'minor',
  date: format(new Date(), 'yyyy-MM-dd'),
  place: '',
  description: '',
});

/** Stays mounted while closed, so a half-written report is still there when it is opened again. */
function ReportDialog({
  open,
  standalone,
  onClose,
  onSaved,
}: {
  open: boolean;
  standalone: boolean;
  onClose: () => void;
  onSaved: (kind: Incident['kind']) => void;
}) {
  const ui = useUi();
  const [form, setForm] = useState(blankReport);
  const [picked, setPicked] = useState<MiniStudent[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const merit = form.kind === 'merit';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await welfareApi.report({ ...form, studentIds: picked.map((student) => student._id) }, files);
      setForm(blankReport());
      setPicked([]);
      setFiles([]);
      onSaved(form.kind);
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={open}
      onClose={onClose}
      title="Report or praise"
      size="xl"
      ariaLabelledBy="report-title"
      overlayClassName={standalone ? 'ms-theme ms-app' : ''}
      className={standalone ? '!max-w-2xl !bg-ms-page' : ''}
      headerClassName={standalone ? '!border-ms-line' : ''}
      closeOnOverlayClick={false}
      closeOnEscape={!saving}
      enableSwipeToDismiss={false}
    >
      <form onSubmit={submit} className="space-y-5">
        <div role="radiogroup" aria-label="Kind" className="flex flex-wrap gap-x-6 gap-y-2">
          {(['concern', 'merit'] as const).map((kind) => (
            <label key={kind} className={ui.check}>
              <input
                type="radio"
                name="kind"
                className="h-[18px] w-[18px]"
                style={standalone ? { accentColor: 'rgb(var(--ms-accent))' } : undefined}
                checked={form.kind === kind}
                onChange={() => setForm({ ...form, kind, category: kind === 'merit' ? 'helping' : 'misconduct' })}
              />
              {kind === 'merit' ? 'Merit (something good)' : 'Concern'}
            </label>
          ))}
        </div>

        <StudentPicker
          label="Student"
          onPick={(student) => setPicked((all) => (all.some((other) => other._id === student._id) ? all : [...all, student]))}
        />
        {picked.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Students in this report">
            {picked.map((student) => (
              <li key={student._id} className={ui.pill}>
                {studentName(student)}
                <button
                  type="button"
                  aria-label={`Remove ${studentName(student)}`}
                  onClick={() => setPicked((all) => all.filter((other) => other._id !== student._id))}
                  className="inline-flex h-6 w-6 items-center justify-center !p-0"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={ui.label}>
            What happened
            <select className={ui.select} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {Object.entries(merit ? MERIT_CATEGORIES : CONCERN_CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!merit && (
            <label className={ui.label}>
              How serious
              <select className={ui.select} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                {Object.entries(SEVERITY_TEXT).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={ui.label}>
            Date
            <input type="date" className={ui.input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label className={ui.label}>
            Where
            <input
              className={ui.input}
              value={form.place}
              onChange={(e) => setForm({ ...form, place: e.target.value })}
              placeholder="Classroom, bus, canteen…"
            />
          </label>
        </div>
        <label className={ui.label}>
          Details *
          <textarea className={ui.textarea} rows={6} maxLength={DETAILS_MAX} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <p className={`${ui.meta} !mt-2`}>
          Parents see this and any files as soon as you save. Please don't name or show other students.
          {!merit && form.severity === 'serious' && ' The school admin also gets serious concerns.'}
          {form.description.length > DETAILS_MAX - 500 && ` ${DETAILS_MAX - form.description.length} characters left.`}
        </p>
        <AttachmentPicker files={files} onChange={setFiles} disabled={saving} />

        {error && (
          <p role="alert" className={ui.alertError}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className={ui.btnGhost} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className={ui.btnPrimary} disabled={saving || !picked.length || !form.description.trim()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
}
