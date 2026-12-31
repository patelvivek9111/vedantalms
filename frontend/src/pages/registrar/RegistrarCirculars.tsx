import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useTab } from './useTab';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { currentAcademicYear, timetableApi } from './timetableApi';
import { attendanceApi } from './attendanceApi';
import {
  CATEGORY_LABEL,
  CHANNEL_LABEL,
  Category,
  Channel,
  Circular,
  Draft,
  GROUP_LABEL,
  Group,
  Notice,
  Preview,
  Report,
  Template,
  circularsApi,
} from './circularsApi';
import { words } from '../../utils/plainText';

type Tab = 'sent' | 'write' | 'received' | 'templates';
const EMPTY: Draft = { title: '', body: '', category: 'general', scope: 'school', classGroupIds: [], groups: ['parents'], channels: ['in_app'] };
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/** Circulars: the Office writes to anyone; class teachers write to their own classes. */
export function RegistrarCirculars() {
  const { user } = useAuth();
  const office = ['admin', 'registrar'].includes(String(user?.role));
  const [tab, setTab] = useTab<Tab>(office ? ['sent', 'write', 'received', 'templates'] : ['sent', 'write', 'received'], 'sent');
  const [classes, setClasses] = useState<{ _id: string; label: string }[]>([]);
  const [editing, setEditing] = useState<Circular | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);

  useEffect(() => {
    if (office) {
      timetableApi
        .classes(currentAcademicYear())
        .then((r) => setClasses(r.data.map((c) => ({ _id: c._id, label: c.label }))))
        .catch(() => setClasses([]));
    } else {
      attendanceApi
        .myClasses()
        .then((r) => setClasses(r.data.filter((c) => c.isClassTeacher).map((c) => ({ _id: c._id, label: c.label }))))
        .catch(() => setClasses([]));
    }
  }, [office]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'sent', label: 'Circulars' },
    { id: 'write', label: 'Write' },
    { id: 'received', label: 'Received' },
    ...(office ? [{ id: 'templates' as Tab, label: 'Templates' }] : []),
  ];

  return (
    <div className={office ? ru.page : 'mx-auto max-w-4xl space-y-4 px-4 py-6'}>
      <div>
        <h1 className={ru.title}>Notices</h1>
        <p className={ru.subtitle}>
          {office ? 'Notices to the whole school, some classes, or staff, with a record of who got and read each one.' : 'Notices to the parents and students of your class.'}
        </p>
      </div>
      <div className={ru.tabRow} role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? ru.tabActive : ru.tab}
            onClick={() => {
              setTab(t.id);
              setReportId(null);
              if (t.id === 'write') setEditing(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'sent' && !reportId && (
        <SentList
          onOpen={(c) => (c.status === 'draft' ? (setEditing(c), setTab('write')) : setReportId(c._id))}
        />
      )}
      {tab === 'sent' && reportId && <ReportView id={reportId} onBack={() => setReportId(null)} />}
      {tab === 'write' && (
        <Compose
          key={editing?._id || 'new'}
          office={office}
          classes={classes}
          initial={editing}
          onSent={(id) => {
            setEditing(null);
            setReportId(id);
            setTab('sent');
          }}
          onSaved={() => setTab('sent')}
        />
      )}
      {tab === 'received' && <NoticeList />}
      {tab === 'templates' && office && <Templates />}
    </div>
  );
}

function SentList({ onOpen }: { onOpen: (c: Circular) => void }) {
  const [rows, setRows] = useState<Circular[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    circularsApi
      .list()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load circulars')));
  }, []);
  if (error) return <div className={ru.alertError}>{error}</div>;
  return (
    <ul className={ru.list}>
      {rows && !rows.length && <li className={ru.empty}>No circulars yet. Use Write to send the first one.</li>}
      {rows?.map((c) => (
        <li key={c._id}>
          <button className={`${ru.listItem} flex w-full flex-wrap justify-between gap-2 text-left`} onClick={() => onOpen(c)}>
            <span>
              <span className="font-medium">{c.title}</span>
              <span className={`${ru.muted} block text-xs`}>
                {c.scope === 'school' ? 'Whole school' : (c.classLabels || []).join(', ')} · {c.groups.map((g) => GROUP_LABEL[g]).join(', ')}
              </span>
            </span>
            <span className="text-right">
              {c.status === 'draft' ? (
                <span className={ru.pillWarn}>Draft</span>
              ) : (
                <>
                  <span className={ru.pillOk}>
                    Read {c.readCount || 0}/{c.recipientCount}
                  </span>
                  <span className={`${ru.muted} block text-xs`}>{fmt(c.sentAt)}</span>
                </>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Compose({
  office,
  classes,
  initial,
  onSent,
  onSaved,
}: {
  office: boolean;
  classes: { _id: string; label: string }[];
  initial: Circular | null;
  onSent: (id: string) => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(
    initial
      ? { title: initial.title, body: initial.body, category: initial.category, scope: initial.scope, classGroupIds: initial.classGroupIds, groups: initial.groups, channels: initial.channels }
      : { ...EMPTY, scope: office ? 'school' : 'classes' }
  );
  const [id, setId] = useState<string | null>(initial?._id || null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    circularsApi
      .templates()
      .then((r) => setTemplates(r.data))
      .catch(() => setTemplates([]));
  }, []);

  const audienceKey = JSON.stringify([draft.scope, draft.classGroupIds, draft.groups]);
  useEffect(() => {
    if (draft.scope === 'classes' && !draft.classGroupIds.length) return setPreview(null);
    const t = setTimeout(() => {
      circularsApi
        .preview({ scope: draft.scope, classGroupIds: draft.classGroupIds, groups: draft.groups })
        .then((r) => setPreview(r.data))
        .catch(() => setPreview(null));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey]);

  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async () => {
    const r = id ? await circularsApi.update(id, draft) : await circularsApi.create(draft);
    setId(r.data._id);
    return r.data._id;
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };
  const valid = draft.title.trim() && draft.body.trim() && draft.groups.length && draft.channels.length && (draft.scope === 'school' || draft.classGroupIds.length);
  const groups: Group[] = office ? ['parents', 'students', 'staff'] : ['parents', 'students'];

  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      <div className={ru.card}>
        {templates.length > 0 && !id && (
          <label className={ru.label}>
            Start from a template
            <select
              aria-label="Template"
              className={ru.select}
              value=""
              onChange={(e) => {
                const t = templates.find((x) => x._id === e.target.value);
                if (t) setDraft((d) => ({ ...d, title: t.title, body: t.body, category: t.category }));
              }}
            >
              <option value="">Choose…</option>
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className={`${ru.label} sm:col-span-2`}>
            Title
            <input aria-label="Title" className={ru.input} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className={ru.label}>
            Type
            <select aria-label="Type" className={ru.select} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as Category })}>
              {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={`${ru.label} mt-3`}>
          Message
          <textarea aria-label="Message" className={`${ru.input} min-h-[140px]`} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        </label>
      </div>

      <div className={ru.card}>
        <div className={ru.cardTitle}>Who gets it</div>
        {office && (
          <div className="mt-2 flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={draft.scope === 'school'} onChange={() => setDraft({ ...draft, scope: 'school' })} /> Whole school
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={draft.scope === 'classes'} onChange={() => setDraft({ ...draft, scope: 'classes' })} /> Some classes
            </label>
          </div>
        )}
        {draft.scope === 'classes' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {!classes.length && <span className={ru.muted}>{office ? 'Set up classes under Timetable first.' : 'You are not class teacher of any class.'}</span>}
            {classes.map((c) => (
              <label key={c._id} className="flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1 text-sm dark:border-gray-700">
                <input type="checkbox" checked={draft.classGroupIds.includes(c._id)} onChange={() => setDraft({ ...draft, classGroupIds: toggle(draft.classGroupIds, c._id) })} />
                {c.label}
              </label>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {groups.map((g) => (
            <label key={g} className="flex items-center gap-1.5">
              <input type="checkbox" checked={draft.groups.includes(g)} onChange={() => setDraft({ ...draft, groups: toggle(draft.groups, g) })} />
              {GROUP_LABEL[g]}
            </label>
          ))}
        </div>
        <div className={`${ru.cardTitle} mt-4`}>How</div>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => {
            const notReady = (c === 'sms' && !preview?.smsReady) || (c === 'whatsapp' && !preview?.whatsappReady);
            return (
              <label key={c} className="flex items-center gap-1.5">
                <input type="checkbox" checked={draft.channels.includes(c)} onChange={() => setDraft({ ...draft, channels: toggle(draft.channels, c) })} />
                {CHANNEL_LABEL[c]}
                {notReady && <span className={ru.pillOff}>not set up yet</span>}
              </label>
            );
          })}
        </div>
        {preview && (
          <div className={`${ru.alertInfo} mt-3`}>
            Goes to {preview.total} {preview.total === 1 ? 'person' : 'people'} ({groups.filter((g) => draft.groups.includes(g)).map((g) => `${preview.byGroup[g]} ${GROUP_LABEL[g].toLowerCase()}`).join(', ')}).
            {' '}
            {preview.withAppLogin} use the app, {preview.withEmail} have an email address.
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <button className={ru.btnSecondary} disabled={busy || !valid} onClick={() => run(async () => (await save(), onSaved()))}>
          Save draft
        </button>
        <button
          className={ru.btnPrimary}
          disabled={busy || !valid || preview?.total === 0}
          onClick={() =>
            run(async () => {
              if (!window.confirm(`Send "${draft.title}" to ${preview?.total ?? 'all selected'} people now? It cannot be unsent.`)) return;
              const sid = await save();
              await circularsApi.send(sid);
              onSent(sid);
            })
          }
        >
          {busy ? 'Sending…' : 'Send now'}
        </button>
      </div>
    </div>
  );
}

function ReportView({ id, onBack }: { id: string; onBack: () => void }) {
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    circularsApi
      .report(id, { filter: filter || undefined, page })
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the delivery log')));
  }, [id, filter, page]);
  return (
    <div className="space-y-4">
      <button className={ru.cardAction} onClick={onBack}>
        ← All circulars
      </button>
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <>
          <div className={ru.card}>
            <div className={ru.cardTitle}>{data.circular.title}</div>
            <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{data.circular.body}</p>
            <p className={`${ru.muted} mt-2 text-xs`}>Sent {fmt(data.circular.sentAt)}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Read</div>
              <div className={ru.kpiValue}>
                {data.read}/{data.total}
              </div>
            </div>
            {(Object.entries(data.channels) as [Channel, { sent: number; failed: number; skipped: number }][]).map(([c, s]) => (
              <div key={c} className={ru.kpi}>
                <div className={ru.kpiLabel}>{CHANNEL_LABEL[c]}</div>
                <div className={ru.kpiValue}>{s.sent}</div>
                <div className={`${ru.muted} text-xs`}>
                  {s.failed ? `${s.failed} failed · ` : ''}
                  {s.skipped} skipped
                </div>
              </div>
            ))}
          </div>
          <label className={ru.label}>
            Show
            <select aria-label="Show" className={`${ru.select} max-w-xs`} value={filter} onChange={(e) => (setFilter(e.target.value), setPage(1))}>
              <option value="">Everyone</option>
              <option value="unread">Not read yet</option>
              <option value="failed">Failed</option>
              <option value="no_login">No app login</option>
            </select>
          </label>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
            <table className="min-w-full text-sm" aria-label="Delivery log">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="p-2">Name</th>
                  <th className="p-2">Group</th>
                  {data.circular.channels.map((c) => (
                    <th key={c} className="p-2">
                      {CHANNEL_LABEL[c]}
                    </th>
                  ))}
                  <th className="p-2">Read</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r._id} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="p-2">{r.name || '–'}</td>
                    <td className="p-2">{GROUP_LABEL[r.group]}</td>
                    {data.circular.channels.map((c) => {
                      const s = r.channels.find((x) => x.channel === c);
                      return (
                        <td key={c} className="p-2" title={s?.reason || ''}>
                          {s ? <span className={s.status === 'sent' ? ru.pillOk : s.status === 'failed' ? ru.pillWarn : ru.pillOff}>{words(s.status)}</span> : '–'}
                        </td>
                      );
                    })}
                    <td className="p-2">{r.readAt ? fmt(r.readAt) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && <div className={ru.empty}>Nobody here.</div>}
          </div>
          {data.pages > 1 && (
            <div className="flex items-center gap-2">
              <button className={ru.btnSecondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <span className={ru.muted}>
                Page {data.page} of {data.pages}
              </span>
              <button className={ru.btnSecondary} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Circulars this person received (staff and students). */
export function NoticeList({ load = circularsApi.inbox, markRead = circularsApi.markRead }: { load?: () => Promise<{ data: Notice[] }>; markRead?: (id: string) => Promise<unknown> }) {
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    load()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load notices')));
  }, [load]);
  useEffect(reload, [reload]);
  const toggle = (n: Notice) => {
    setOpen(open === n._id ? null : n._id);
    if (!n.readAt) {
      void markRead(n._id).catch(() => undefined);
      setRows((rs) => rs?.map((x) => (x._id === n._id ? { ...x, readAt: new Date().toISOString() } : x)) || rs);
    }
  };
  if (error) return <div className={ru.alertError}>{error}</div>;
  return (
    <ul className={ru.list}>
      {rows && !rows.length && <li className={ru.empty}>No notices yet.</li>}
      {rows?.map((n) => (
        <li key={n._id}>
          <button className={`${ru.listItem} flex w-full flex-col gap-1 text-left sm:flex-row sm:items-start sm:justify-between sm:gap-3`} onClick={() => toggle(n)} aria-expanded={open === n._id}>
            <span className="min-w-0">
              <span className={n.readAt ? '' : 'font-semibold'}>{n.title}</span>
              {n.category !== 'general' && <span className="ml-2 text-[15px] font-medium opacity-80">{CATEGORY_LABEL[n.category]}</span>}
            </span>
            <span className="shrink-0 text-[15px] opacity-80">{fmt(n.sentAt)}</span>
          </button>
          {open === n._id && <div className="whitespace-pre-wrap px-4 pb-4 text-[16px] leading-relaxed">{n.body}</div>}
        </li>
      ))}
    </ul>
  );
}

function Templates() {
  const [rows, setRows] = useState<Template[]>([]);
  const [form, setForm] = useState<Partial<Template> & { _id?: string }>({ name: '', title: '', body: '', category: 'general' });
  const [error, setError] = useState('');
  const reload = () =>
    circularsApi
      .templates()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load templates')));
  useEffect(() => {
    void reload();
  }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const { _id, ...body } = form;
      if (_id) await circularsApi.updateTemplate(_id, body);
      else await circularsApi.createTemplate(body);
      setForm({ name: '', title: '', body: '', category: 'general' });
      void reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the template'));
    }
  };
  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      <form className={ru.card} onSubmit={save}>
        <div className={ru.cardTitle}>{form._id ? 'Edit template' : 'New template'}</div>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className={ru.label}>
            Name
            <input aria-label="Template name" className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className={ru.label}>
            Title
            <input aria-label="Template title" className={ru.input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
        </div>
        <label className={`${ru.label} mt-3`}>
          Message
          <textarea aria-label="Template message" className={`${ru.input} min-h-[100px]`} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </label>
        <label className={`${ru.label} mt-3`}>
          DLT template id (for SMS, optional)
          <input aria-label="DLT template id" className={ru.input} value={form.dltTemplateId || ''} onChange={(e) => setForm({ ...form, dltTemplateId: e.target.value })} />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          {form._id && (
            <button type="button" className={ru.btnGhost} onClick={() => setForm({ name: '', title: '', body: '', category: 'general' })}>
              Cancel
            </button>
          )}
          <button className={ru.btnPrimary} type="submit" disabled={!form.name?.trim() || !form.title?.trim() || !form.body?.trim()}>
            Save template
          </button>
        </div>
      </form>
      <ul className={ru.list}>
        {!rows.length && <li className={ru.empty}>No templates yet.</li>}
        {rows.map((t) => (
          <li key={t._id} className={`${ru.listItem} flex justify-between gap-2`}>
            <span>
              <span className="font-medium">{t.name}</span>
              <span className={`${ru.muted} block text-xs`}>{t.title}</span>
            </span>
            <span className="flex gap-2">
              <button className={ru.btnGhost} onClick={() => setForm(t)}>
                Edit
              </button>
              <button
                className={ru.btnDanger}
                onClick={() =>
                  void circularsApi
                    .deleteTemplate(t._id)
                    .then(reload)
                    .catch((err) => setError(errorMessage(err, 'Could not delete')))
                }
              >
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Students and staff: notices sent to them. */
export function MyNotices() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <h1 className={ru.title}>Notices</h1>
      <NoticeList />
    </div>
  );
}

export default RegistrarCirculars;
