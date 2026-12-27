import React, { useEffect, useMemo, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { MarksSheet, UNI_STATUS_LABEL, collegeApi } from '../registrar/collegeApi';

type Row = { internal: string; external: string; absent: boolean };
const name = (s: { firstName: string; lastName?: string }) => [s.firstName, s.lastName].filter(Boolean).join(' ');

/** Internal and external marks for one course in one university exam. */
export function CollegeMarkSheet({ examId, courseCode }: { examId: string; courseCode: string }) {
  const [sheet, setSheet] = useState<MarksSheet | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const take = (s: MarksSheet) => {
    setSheet(s);
    setRows(Object.fromEntries(s.rows.map((r) => [r.student._id, { internal: r.internal === null ? '' : String(r.internal), external: r.external === null ? '' : String(r.external), absent: r.absent }])));
  };

  useEffect(() => {
    setError('');
    setNotice('');
    setSheet(null);
    collegeApi
      .marks(examId, courseCode)
      .then((r) => take(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the marks sheet')));
  }, [examId, courseCode]);

  const bad = useMemo(() => {
    if (!sheet) return 0;
    let n = 0;
    for (const r of Object.values(rows)) {
      if (r.absent) continue;
      for (const [v, max] of [[r.internal, sheet.course.internalMax], [r.external, sheet.course.externalMax]] as [string, number][]) {
        if (v === '') continue;
        const x = Number(v);
        if (!Number.isFinite(x) || x < 0 || x > max) n += 1;
      }
    }
    return n;
  }, [rows, sheet]);

  if (error && !sheet) return <p className={ru.alertError}>{error}</p>;
  if (!sheet) return <p className="text-sm text-slate-500">Loading…</p>;

  const save = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const body = Object.entries(rows)
        .filter(([, r]) => r.absent || r.internal !== '' || r.external !== '')
        .map(([studentId, r]) => ({ studentId, internal: r.internal === '' ? null : r.internal, external: r.external === '' ? null : r.external, absent: r.absent }));
      const res = await collegeApi.saveMarks(examId, courseCode, body);
      take(res.data);
      setNotice(`Saved ${body.length} student${body.length === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the marks'));
    } finally {
      setSaving(false);
    }
  };

  const set = (id: string, patch: Partial<Row>) => setRows((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const c = sheet.course;
  return (
    <section className={ru.card} aria-label="University marks sheet">
      <div className={ru.cardHead}>
        <div>
          <h3 className={ru.cardTitle}>
            {c.courseCode} {c.title} · {sheet.exam.name}
          </h3>
          <p className="text-xs text-slate-500">
            {UNI_STATUS_LABEL[sheet.exam.status]} · internal out of {c.internalMax}, external out of {c.externalMax} · {sheet.rows.length} candidates
          </p>
        </div>
        {sheet.editable && (
          <button type="button" className={ru.btnPrimary} onClick={save} disabled={saving || bad > 0}>
            {saving ? 'Saving…' : 'Save marks'}
          </button>
        )}
      </div>
      {!sheet.editable && <p className="mb-2 text-sm text-slate-600">Marks entry is not open, so this sheet is read-only.</p>}
      {bad > 0 && <p className={ru.alertError}>{bad} mark{bad === 1 ? ' is' : 's are'} out of range.</p>}
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {sheet.rows.length === 0 ? (
        <p className="text-sm text-slate-500">No approved candidates for this paper.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500">
                <th className="py-2">Adm. no.</th>
                <th>Student</th>
                <th>Internal</th>
                <th>External</th>
                <th>Absent</th>
                <th>Grace</th>
                <th>Total</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((x) => {
                const r = rows[x.student._id];
                const n = name(x.student);
                return (
                  <tr key={x.student._id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1.5 text-slate-500">{x.student.admissionNumber}</td>
                    <td className="font-medium">{n}</td>
                    <td>
                      <input aria-label={`Internal for ${n}`} inputMode="decimal" className="min-h-[44px] w-20 rounded-md border border-slate-300 px-3 py-2 text-[16px] dark:border-slate-600 dark:bg-slate-900" value={r.internal} disabled={!sheet.editable || r.absent} onChange={(e) => set(x.student._id, { internal: e.target.value })} />
                    </td>
                    <td>
                      <input aria-label={`External for ${n}`} inputMode="decimal" className="min-h-[44px] w-20 rounded-md border border-slate-300 px-3 py-2 text-[16px] dark:border-slate-600 dark:bg-slate-900" value={r.external} disabled={!sheet.editable || r.absent} onChange={(e) => set(x.student._id, { external: e.target.value })} />
                    </td>
                    <td>
                      <input type="checkbox" aria-label={`Absent: ${n}`} checked={r.absent} disabled={!sheet.editable} onChange={(e) => set(x.student._id, { absent: e.target.checked })} />
                    </td>
                    <td>{x.moderation ? `+${x.moderation}` : ''}</td>
                    <td>{x.absent ? 'AB' : x.total ?? '–'}</td>
                    <td className={x.passed === false ? 'font-semibold text-red-700' : 'font-semibold'}>
                      {x.grade || '–'}
                      {x.attempt && x.attempt > 1 ? <span className="ml-1 text-xs text-slate-500">(attempt {x.attempt})</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default CollegeMarkSheet;
