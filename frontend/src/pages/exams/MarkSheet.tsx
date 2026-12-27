import React, { useEffect, useMemo, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { studentName } from '../registrar/attendanceApi';
import { EXAM_STATUS_LABEL, Sheet, examsApi } from '../registrar/examsApi';

type Row = { marks: Record<string, string>; absent: boolean; remark: string };

/** One mark sheet: a row per student, a column per marks component. */
export function MarkSheet({ examId, classSubjectId, onSaved }: { examId: string; classSubjectId: string; onSaved?: () => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const take = (s: Sheet) => {
    setSheet(s);
    const r: Record<string, Row> = {};
    for (const x of s.rows) {
      r[x.student._id] = {
        marks: Object.fromEntries(s.exam.components.map((c) => [c.key, x.marks[c.key] === undefined ? '' : String(x.marks[c.key])])),
        absent: x.absent,
        remark: x.remark,
      };
    }
    setRows(r);
  };

  useEffect(() => {
    setError('');
    setNotice('');
    examsApi
      .sheet(examId, classSubjectId)
      .then((r) => take(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the mark sheet')));
  }, [examId, classSubjectId]);

  const maxTotal = useMemo(() => (sheet ? sheet.exam.components.reduce((a, c) => a + c.maxMarks, 0) : 0), [sheet]);
  const badCells = useMemo(() => {
    if (!sheet) return 0;
    let n = 0;
    for (const r of Object.values(rows)) {
      if (r.absent) continue;
      for (const c of sheet.exam.components) {
        const v = r.marks[c.key];
        if (v === '') continue;
        const num = Number(v);
        if (!Number.isFinite(num) || num < 0 || num > c.maxMarks) n += 1;
      }
    }
    return n;
  }, [rows, sheet]);

  if (error && !sheet) return <p className={ru.alertError}>{error}</p>;
  if (!sheet) return <p className="text-sm text-slate-500">Loading…</p>;

  const set = (sid: string, patch: Partial<Row>) => setRows((all) => ({ ...all, [sid]: { ...all[sid], ...patch } }));
  const total = (r: Row) => (r.absent ? null : Object.values(r.marks).reduce((a, v) => a + (v === '' || !Number.isFinite(Number(v)) ? 0 : Number(v)), 0));
  const filled = Object.values(rows).filter((r) => r.absent || Object.values(r.marks).some((v) => v !== '')).length;

  const save = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const body = Object.entries(rows)
        .filter(([, r]) => r.absent || Object.values(r.marks).some((v) => v !== '') || r.remark)
        .map(([studentId, r]) => ({ studentId, absent: r.absent, remark: r.remark, marks: Object.fromEntries(Object.entries(r.marks).filter(([, v]) => v !== '')) }));
      const res = await examsApi.saveSheet(examId, classSubjectId, body);
      take(res.data);
      setNotice(`Saved marks for ${body.length} student${body.length === 1 ? '' : 's'}.`);
      onSaved?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the marks'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={ru.card} aria-label="Mark sheet">
      <div className={ru.cardHead}>
        <div>
          <h3 className={ru.cardTitle}>
            {sheet.exam.name}: {sheet.subject}, class {sheet.classLabel}
          </h3>
          <p className="text-xs text-slate-500">
            {EXAM_STATUS_LABEL[sheet.exam.status]} · {filled} of {sheet.rows.length} entered · out of {maxTotal}
          </p>
        </div>
        {sheet.editable && (
          <button type="button" className={ru.btnPrimary} onClick={save} disabled={saving || badCells > 0}>
            {saving ? 'Saving…' : 'Save marks'}
          </button>
        )}
      </div>
      {!sheet.editable && <p className="mb-2 text-sm text-slate-600">Marks entry is closed, so this sheet is read-only.</p>}
      {badCells > 0 && <p className={ru.alertError}>{badCells} mark{badCells === 1 ? ' is' : 's are'} above the maximum or not a number.</p>}
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500">
              <th className="py-2 pr-2">Roll</th>
              <th className="py-2 pr-2">Student</th>
              {sheet.exam.components.map((c) => (
                <th key={c.key} className="py-2 pr-2">
                  {c.label} ({c.maxMarks})
                </th>
              ))}
              <th className="py-2 pr-2">Absent</th>
              <th className="py-2 pr-2">Total</th>
              <th className="py-2">Remark</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((x) => {
              const r = rows[x.student._id];
              if (!r) return null;
              const name = studentName(x.student);
              return (
                <tr key={x.student._id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1.5 pr-2 text-slate-500">{x.student.rollNumber}</td>
                  <td className="py-1.5 pr-2 font-medium">{name}</td>
                  {sheet.exam.components.map((c) => {
                    const v = r.marks[c.key];
                    const bad = v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > c.maxMarks);
                    return (
                      <td key={c.key} className="py-1.5 pr-2">
                        <input
                          aria-label={`${c.label} for ${name}`}
                          inputMode="decimal"
                          className={`min-h-[44px] w-20 rounded-md border px-3 py-2 text-[16px] ${bad ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'} bg-white dark:bg-slate-900`}
                          value={v}
                          disabled={!sheet.editable || r.absent}
                          onChange={(e) => set(x.student._id, { marks: { ...r.marks, [c.key]: e.target.value } })}
                        />
                      </td>
                    );
                  })}
                  <td className="py-1.5 pr-2">
                    <input type="checkbox" aria-label={`Absent: ${name}`} checked={r.absent} disabled={!sheet.editable} onChange={(e) => set(x.student._id, { absent: e.target.checked })} />
                  </td>
                  <td className="py-1.5 pr-2 font-semibold">{r.absent ? 'AB' : total(r)}</td>
                  <td className="py-1.5">
                    <input
                      aria-label={`Remark for ${name}`}
                      className="min-h-[44px] w-full min-w-[8rem] rounded-md border border-slate-300 bg-white px-3 py-2 text-[16px] dark:border-slate-600 dark:bg-slate-900"
                      value={r.remark}
                      disabled={!sheet.editable}
                      onChange={(e) => set(x.student._id, { remark: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default MarkSheet;
