import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { ru } from './registrarUi';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarUrl } from './registrarApi';
import { errorMessage } from './sisPeopleApi';

type Paper = { _id: string; type: string; label?: string; status: 'pending' | 'received' | 'verified'; note?: string; fileAssetId?: string | null; fileName?: string; fileSize?: number; updatedAt: string };
type HistoryRow = { at: string; by: string; action: string; text: string; changes: { field: string; from: string; to: string; note?: string }[]; detail: string };
type Sibling = { student: { _id: string; admissionNumber: string; firstName: string; lastName?: string; classLevel?: string; section?: string; status: string }; through: string[] };

const dayTime = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const PAPER_STATUS: Record<string, string> = { pending: 'Still to come', received: 'Received', verified: 'Checked' };
const send = async <T,>(method: 'post' | 'delete', path: string, body?: FormData | object) => (await axios[method](registrarUrl(path), method === 'delete' ? { headers: registrarAuthHeaders() } : body, method === 'delete' ? undefined : { headers: registrarAuthHeaders() })).data as { data: T };
async function blobUrl(path: string) {
  const res = await axios.get(registrarUrl(path), { headers: registrarAuthHeaders(), responseType: 'blob' });
  return URL.createObjectURL(res.data as Blob);
}

/** The student's photo, with change and remove for the Office. */
export function StudentPhoto({ studentId, hasPhoto, onChange }: { studentId: string; hasPhoto: boolean; onChange: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let made = '';
    if (hasPhoto)
      blobUrl(`/api/sis/students/${studentId}/photo`)
        .then((u) => setUrl((made = u)))
        .catch(() => setUrl(''));
    else setUrl('');
    return () => {
      if (made) URL.revokeObjectURL(made);
    };
  }, [studentId, hasPhoto]);
  const upload = async (file: File) => {
    setError('');
    const fd = new FormData();
    fd.append('photo', file);
    try {
      await send('post', `/api/sis/students/${studentId}/photo`, fd);
      onChange();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the photo'));
    }
  };
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-20 w-16 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-400 dark:border-gray-700 dark:bg-gray-800">{url ? <img src={url} alt="Student" className="h-full w-full object-cover" /> : 'No photo'}</div>
      <div className="flex flex-col gap-1">
        <label className={`${ru.cardAction} cursor-pointer`}>
          {hasPhoto ? 'Change photo' : 'Add photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Photo file" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        </label>
        {hasPhoto && (
          <button
            className={`${ru.cardAction} text-left`}
            onClick={() =>
              send('delete', `/api/sis/students/${studentId}/photo`)
                .then(onChange)
                .catch((err) => setError(errorMessage(err, 'Could not remove')))
            }
          >
            Remove photo
          </button>
        )}
        {error && <span className="text-xs text-red-700">{error}</span>}
      </div>
    </div>
  );
}

/** Papers the school keeps: what has come in, what is checked, and the scans. */
export function StudentPapers({ studentId }: { studentId: string }) {
  const [types, setTypes] = useState<string[]>([]);
  const [rows, setRows] = useState<Paper[]>([]);
  const [form, setForm] = useState<{ type: string; status: string; note: string; file: File | null }>({ type: '', status: 'received', note: '', file: null });
  const [error, setError] = useState('');
  const load = useCallback(() => {
    registrarGet<{ data: { types: string[]; documents: Paper[] } }>(`/api/sis/students/${studentId}/documents`)
      .then((r) => (setTypes(Array.isArray(r?.data?.types) ? r.data.types : []), setRows(Array.isArray(r?.data?.documents) ? r.data.documents : [])))
      .catch((err) => setError(errorMessage(err, 'Could not load papers')));
  }, [studentId]);
  useEffect(load, [load]);
  const save = async () => {
    setError('');
    const fd = new FormData();
    fd.append('type', form.type);
    fd.append('status', form.status);
    fd.append('note', form.note);
    if (form.file) fd.append('file', form.file);
    try {
      await send('post', `/api/sis/students/${studentId}/documents`, fd);
      setForm({ type: '', status: 'received', note: '', file: null });
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  const open = async (p: Paper) => {
    try {
      window.open(await blobUrl(`/api/sis/student-documents/${p._id}/file`), '_blank', 'noopener');
    } catch (err) {
      setError(errorMessage(err, 'Could not open the scan'));
    }
  };
  const missing = types.filter((t) => t !== 'Other' && !rows.some((r) => r.type === t));
  return (
    <section className={ru.card}>
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Papers</h3>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      <ul className={ru.list}>
        {rows.length === 0 && <li className={ru.empty}>No papers recorded yet.</li>}
        {rows.map((p) => (
          <li key={p._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <span>
              <strong>{p.type}</strong>
              {p.note ? ` · ${p.note}` : ''}
              {p.fileName && (
                <button className={`${ru.link} ml-2`} onClick={() => void open(p)}>
                  View scan
                </button>
              )}
            </span>
            <span className="flex items-center gap-2">
              <select
                aria-label={`${p.type} status`}
                className={ru.field}
                value={p.status}
                onChange={(e) =>
                  registrarPatch(`/api/sis/student-documents/${p._id}`, { status: e.target.value })
                    .then(load)
                    .catch((err) => setError(errorMessage(err, 'Could not save')))
                }
              >
                {Object.entries(PAPER_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                className={ru.btnGhost}
                onClick={() =>
                  send('delete', `/api/sis/student-documents/${p._id}`)
                    .then(load)
                    .catch((err) => setError(errorMessage(err, 'Could not remove')))
                }
              >
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className={ru.label}>
          Paper
          <select className={ru.select} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="">Choose</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Status
          <select className={ru.select} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            {Object.entries(PAPER_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Note
          <input className={ru.input} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </label>
        <label className={ru.label}>
          Scan (PDF or photo, optional)
          <input className={ru.input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })} />
        </label>
        <button className={ru.btnPrimary} disabled={!form.type} onClick={() => void save()}>
          Save paper
        </button>
      </div>
      {missing.length > 0 && rows.length > 0 && <p className={`${ru.muted} mt-2`}>Not recorded: {missing.join(', ')}.</p>}
    </section>
  );
}

/** Brothers and sisters at the school (sharing a parent or guardian). */
export function StudentSiblings({ studentId }: { studentId: string }) {
  const [rows, setRows] = useState<Sibling[] | null>(null);
  useEffect(() => {
    registrarGet<{ data: Sibling[] }>(`/api/sis/students/${studentId}/siblings`)
      .then((r) => setRows(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setRows([]));
  }, [studentId]);
  return (
    <section className={ru.card}>
      <h3 className={ru.sectionTitle}>Brothers and sisters here</h3>
      {rows && rows.length === 0 && <p className={ru.muted}>None found through the parents on this record.</p>}
      <ul className="space-y-1 text-sm">
        {rows?.map((s) => (
          <li key={s.student._id}>
            <Link className={ru.link} to={`/registrar/records/${s.student._id}`}>
              {[s.student.firstName, s.student.lastName].filter(Boolean).join(' ')}
            </Link>{' '}
            <span className={ru.muted}>
              Adm {s.student.admissionNumber}
              {s.student.classLevel ? ` · Class ${s.student.classLevel}${s.student.section ? `-${s.student.section}` : ''}` : ''} · through {s.through.join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every change to the record: who, when and what. */
export function StudentHistory({ studentId, refresh = 0, startOpen = false }: { studentId: string; refresh?: number; startOpen?: boolean }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (!open) return;
    registrarGet<{ data: HistoryRow[] }>(`/api/sis/students/${studentId}/history`)
      .then((r) => setRows(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setRows([]));
  }, [studentId, open, refresh]);
  return (
    <section className={ru.card}>
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Change history</h3>
        <button className={ru.cardAction} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && (
        <ul className={ru.list}>
          {rows && rows.length === 0 && <li className={ru.empty}>No changes recorded.</li>}
          {rows?.map((h, i) => (
            <li key={i} className={ru.listItem}>
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  <strong>{h.text}</strong>
                  {h.detail ? ` · ${h.detail}` : ''}
                </span>
                <span className={ru.muted}>
                  {h.by} · {dayTime(h.at)}
                </span>
              </div>
              {h.changes.length > 0 && (
                <ul className={`${ru.muted} mt-1 break-words text-sm`}>
                  {h.changes.map((c, j) => (
                    <li key={j}>
                      {c.note ? `${c.field} ${c.note}` : `${c.field}: ${c.from || '(blank)'} → ${c.to || '(blank)'}`}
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
