import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ru } from './registrarUi';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';
import { errorMessage } from './sisPeopleApi';
import { words } from '../../utils/plainText';

type Endpoint = { _id: string; url: string; description: string; events: string[]; active: boolean; consecutiveFailures: number; disabledReason: string; lastDeliveryAt: string | null; lastStatus: number | null; secret?: string };
type Delivery = { _id: string; event: string; status: 'pending' | 'sent' | 'failed'; attempts: number; responseStatus: number | null; lastError: string; createdAt: string };

const b = '/api/sis/webhooks';
export const webhooksApi = {
  events: () => registrarGet<{ data: { key: string; label: string }[] }>(`${b}/events`),
  list: () => registrarGet<{ data: Endpoint[] }>(b),
  create: (body: { url: string; description: string; events: string[] }) => registrarPost<{ data: Endpoint }>(b, body),
  update: (id: string, body: Partial<Endpoint>) => registrarPatch<{ data: Endpoint }>(`${b}/${id}`, body),
  remove: async (id: string) => (await axios.delete(registrarUrl(`${b}/${id}`), { headers: registrarAuthHeaders() })).data,
  rotate: (id: string) => registrarPost<{ data: Endpoint }>(`${b}/${id}/secret`),
  test: (id: string) => registrarPost<{ data: { ok: boolean; status: number | null; error: string } }>(`${b}/${id}/test`),
  deliveries: (id: string) => registrarGet<{ data: Delivery[] }>(`${b}/${id}/deliveries`),
};

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/** School admin: send events (payments, new students, attendance) to another system. */
export function Webhooks() {
  const [events, setEvents] = useState<{ key: string; label: string }[]>([]);
  const [list, setList] = useState<Endpoint[]>([]);
  const [form, setForm] = useState<{ url: string; description: string; events: string[] } | null>(null);
  const [secret, setSecret] = useState<{ url: string; secret: string } | null>(null);
  const [log, setLog] = useState<{ id: string; rows: Delivery[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    webhooksApi
      .list()
      .then((r) => setList(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load webhooks')));
  }, []);
  useEffect(() => {
    webhooksApi
      .events()
      .then((r) => setEvents(r.data))
      .catch(() => setEvents([]));
    load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError('');
    setNotice('');
    try {
      await fn();
      if (done) setNotice(done);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Something went wrong'));
    }
  };
  const label = (k: string) => events.find((e) => e.key === k)?.label || k;
  return (
    <section className={`${ru.card} space-y-3`} aria-label="Webhooks">
      <div>
        <h3 className={ru.cardTitle}>Webhooks</h3>
        <p className={`${ru.muted} mt-1 text-sm`}>
          Send events to your accounts software or another tool. Each send is signed with a secret so the other side can check it came from MySl8te. Only ids, admission numbers, class
          and amounts are sent, never phone numbers, health or category.
        </p>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {secret && (
        <div className={ru.alertInfo}>
          <p>
            Signing secret for {secret.url}. Copy it now; it will not be shown again.
          </p>
          <code className="mt-1 block break-all rounded bg-white px-2 py-1 font-mono text-xs dark:bg-gray-900">{secret.secret}</code>
          <button type="button" className={`${ru.btnGhost} mt-1`} onClick={() => setSecret(null)}>
            I have copied it
          </button>
        </div>
      )}
      {form ? (
        <div className={`${ru.cardMuted} space-y-2`} aria-label="New webhook">
          <label className={ru.label}>
            Address (https://)
            <input className={ru.input} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/mysl8te" />
          </label>
          <label className={ru.label}>
            What it is for
            <input className={ru.input} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Tally bridge" />
          </label>
          <fieldset>
            <legend className="text-sm font-semibold">Send when</legend>
            {events.map((e) => (
              <label key={e.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.events.includes(e.key)} onChange={() => setForm({ ...form, events: form.events.includes(e.key) ? form.events.filter((x) => x !== e.key) : [...form.events, e.key] })} /> {e.label}
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <button
              type="button"
              className={ru.btnPrimary}
              disabled={!form.url.trim() || !form.events.length}
              onClick={() =>
                act(async () => {
                  const r = await webhooksApi.create(form);
                  setSecret({ url: r.data.url, secret: r.data.secret || '' });
                  setForm(null);
                })
              }
            >
              Add webhook
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={ru.btnSecondary} onClick={() => setForm({ url: '', description: '', events: [] })}>
          New webhook
        </button>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-gray-500">No webhooks yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {list.map((w) => (
            <li key={w._id} className="space-y-1 py-2 text-sm">
              <p className="font-medium break-all">
                {w.url} {w.description && <span className="font-normal text-gray-500">· {w.description}</span>}
              </p>
              <p className="text-xs text-gray-500">
                {w.active ? 'On' : 'Off'}
                {w.disabledReason ? ` (${w.disabledReason})` : ''} · {w.events.map(label).join(', ')}
                {w.lastDeliveryAt ? ` · last sent ${when(w.lastDeliveryAt)}, answer ${w.lastStatus ?? 'none'}` : ''}
                {w.consecutiveFailures ? ` · ${w.consecutiveFailures} failures in a row` : ''}
              </p>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={ru.cardAction}
                  onClick={() =>
                    act(async () => {
                      const r = await webhooksApi.test(w._id);
                      if (!r.data.ok) throw new Error(`Test failed: ${r.data.error || r.data.status}`);
                    }, 'Test sent and answered.')
                  }
                >
                  Send a test
                </button>
                <button type="button" className={ru.cardAction} onClick={() => act(() => webhooksApi.update(w._id, { active: !w.active }))}>
                  {w.active ? 'Switch off' : 'Switch on'}
                </button>
                <button
                  type="button"
                  className={ru.cardAction}
                  onClick={() =>
                    act(async () => {
                      const r = await webhooksApi.rotate(w._id);
                      setSecret({ url: w.url, secret: r.data.secret || '' });
                    })
                  }
                >
                  New secret
                </button>
                <button type="button" className={ru.cardAction} onClick={async () => setLog({ id: w._id, rows: (await webhooksApi.deliveries(w._id)).data })}>
                  Recent sends
                </button>
                <button type="button" className={ru.cardAction} onClick={() => window.confirm(`Delete the webhook to ${w.url}?`) && act(() => webhooksApi.remove(w._id), 'Webhook deleted.')}>
                  Delete
                </button>
              </div>
              {log?.id === w._id && (
                <ul className="mt-1 text-xs">
                  {log.rows.length === 0 && <li className="text-gray-500">Nothing sent yet.</li>}
                  {log.rows.map((d) => (
                    <li key={d._id}>
                      {when(d.createdAt)} · {label(d.event)} · {words(d.status)}
                      {d.responseStatus ? ` (${d.responseStatus})` : ''}
                      {d.attempts > 1 ? ` · ${d.attempts} tries` : ''}
                      {d.lastError && d.status !== 'sent' ? ` · ${d.lastError}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Download the school's classes and people as a OneRoster 1.2 file, for rostering other learning tools. */
export function OneRosterExport() {
  const [guardians, setGuardians] = useState(false);
  const [contact, setContact] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const q = new URLSearchParams({ guardians: guardians ? '1' : '0', contact: contact ? '1' : '0' });
      const res = await axios.get(registrarUrl(`/api/sis/oneroster.zip?${q}`), { headers: registrarAuthHeaders(), responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'oneroster.zip';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorMessage(err, 'Could not make the file'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${ru.card} space-y-2`} aria-label="OneRoster export">
      <h3 className={ru.cardTitle}>OneRoster file</h3>
      <p className={`${ru.muted} text-sm`}>
        Many learning apps can set up their classes from a OneRoster file. This one holds this year’s classes, subjects, teachers and students. Dates of birth, category, health and ID numbers are
        never included. Every download is recorded.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={guardians} onChange={(e) => setGuardians(e.target.checked)} /> Include parents and guardians
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} /> Include email addresses and phone numbers
      </label>
      {error && <p className={ru.alertError}>{error}</p>}
      <button type="button" className={ru.btnSecondary} disabled={busy} onClick={download}>
        {busy ? 'Making the file…' : 'Download OneRoster file'}
      </button>
    </section>
  );
}

export default Webhooks;
