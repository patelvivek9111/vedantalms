import React, { useState } from 'react';
import { ru } from './registrarUi';
import { downloadCsv, registrarGet, registrarPost } from './registrarApi';
import { errorMessage } from './sisPeopleApi';

type ImportRow = {
  line: number;
  admissionNumber: string;
  name: string;
  action: 'create' | 'update' | 'error';
  guardians: number;
  errors: string[];
  result?: 'done' | 'failed';
};
type ImportResult = {
  dryRun: boolean;
  columns?: { understood: string[]; leftOut: string[] };
  summary: { rows: number; create: number; update: number; errors: number; guardians: number };
  results?: { created: number; updated: number; guardiansLinked: number; failed: number };
  rows: ImportRow[];
};

const csvCell = (v: unknown) => {
  const s = v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function readFile(file: File, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string | ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    if (as === 'text') reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  });
}

/** Read a .csv as text, or turn the first sheet of an .xlsx into CSV text. */
export async function fileToCsvText(file: File): Promise<string> {
  if (!/\.xlsx$/i.test(file.name)) return (await readFile(file, 'text')) as string;
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await readFile(file, 'buffer')) as ArrayBuffer);
  const sheet = wb.worksheets[0];
  if (!sheet) return '';
  const lines: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c += 1) {
      const value = row.getCell(c).value as unknown;
      const plain =
        value && typeof value === 'object' && !(value instanceof Date)
          ? (value as { text?: string; result?: unknown }).text ?? (value as { result?: unknown }).result ?? ''
          : value;
      cells.push(csvCell(plain));
    }
    lines.push(cells.join(','));
  });
  return lines.join('\n');
}

/** Fields a left-out column can be pointed at. */
const MAP_FIELDS: [string, string][] = [
  ['admission_number', 'Admission number'],
  ['first_name', 'First name (or full name)'],
  ['last_name', 'Last name'],
  ['date_of_birth', 'Date of birth'],
  ['class', 'Class'],
  ['section', 'Section'],
  ['roll_number', 'Roll number'],
  ['house', 'House'],
  ['category', 'Category'],
  ['blood_group', 'Blood group'],
  ['admission_date', 'Admission date'],
  ['phone', 'Student phone'],
  ['address', 'Address'],
  ['guardian1_name', 'Mother or guardian name'],
  ['guardian1_phone', 'Mother or guardian phone'],
  ['guardian2_name', 'Father name'],
  ['guardian2_phone', 'Father phone'],
];
const SOURCES: [string, string][] = [
  ['mysl8te', 'Our template or any spreadsheet'],
  ['fedena', 'Fedena student export'],
  ['entab', 'Entab CampusCare student master'],
];

export function RegistrarRecordsImport({ onDone }: { onDone: () => void }) {
  const [csvText, setCsvText] = useState('');
  const [source, setSource] = useState('mysl8te');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (dryRun: boolean) => {
    setBusy(true);
    setError('');
    try {
      const map = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v));
      const body: Record<string, unknown> = { csvText, dryRun };
      if (source !== 'mysl8te') body.source = source;
      if (Object.keys(map).length) body.mapping = map;
      const res = await registrarPost<{ data: ImportResult }>('/api/sis/students/import', body);
      setResult(res.data);
      if (!dryRun) onDone();
    } catch (err) {
      setError(errorMessage(err, 'Import failed'));
    } finally {
      setBusy(false);
    }
  };

  const template = async () => {
    try {
      const text = await registrarGet<string>('/api/sis/students/import-template');
      downloadCsv('student-import-template.csv', String(text));
    } catch {
      setError('Could not download the template');
    }
  };

  const ok = result && !result.dryRun;
  return (
    <section className={ru.card} aria-label="Import students">
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Import students from a spreadsheet</h3>
        <button type="button" className={ru.cardAction} onClick={() => void template()}>
          Download template
        </button>
      </div>
      <p className={`${ru.muted} mb-3`}>
        Upload a .csv or .xlsx with one student per row. Rows with an admission number that already exists update that
        student, filling only the cells that are not blank. Up to two guardians per row; a guardian with the same phone
        number is shared between siblings. Dates are DD/MM/YYYY.
      </p>
      <label className={`${ru.label} mb-3 max-w-xs`}>
        Coming from
        <select
          className={ru.select}
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setResult(null);
          }}
        >
          {SOURCES.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className={ru.btnSecondary}>
          Choose file
          <input
            type="file"
            accept=".csv,.xlsx,text/csv"
            className="sr-only"
            aria-label="Spreadsheet file"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setResult(null);
              setError('');
              setFileName(file.name);
              try {
                setCsvText(await fileToCsvText(file));
              } catch {
                setError('Could not read that file. Save it as .csv or .xlsx and try again.');
              }
            }}
          />
        </label>
        {fileName && <span className={ru.muted}>{fileName}</span>}
        <button type="button" className={ru.btnSecondary} disabled={!csvText || busy} onClick={() => void send(true)}>
          Check file
        </button>
        <button
          type="button"
          className={ru.btnPrimary}
          disabled={!result || !result.dryRun || busy || result.summary.create + result.summary.update === 0}
          onClick={() => void send(false)}
        >
          {busy ? 'Working…' : 'Import'}
        </button>
      </div>

      {error && <div className={`${ru.alertError} mt-3`}>{error}</div>}

      {result && (
        <div className="mt-4 space-y-3">
          <div className={ok ? ru.alertOk : ru.alertInfo}>
            {ok
              ? `Imported: ${result.results?.created} new, ${result.results?.updated} updated, ${result.results?.guardiansLinked} guardians linked${
                  result.results?.failed ? `, ${result.results.failed} failed` : ''
                }.`
              : `${result.summary.rows} rows: ${result.summary.create} new, ${result.summary.update} to update, ${result.summary.errors} with problems, ${result.summary.guardians} guardians. Rows with problems are skipped.`}
          </div>
          {result.dryRun && result.columns && result.columns.leftOut.length > 0 && (
            <div className={ru.cardMuted}>
              <p className="text-sm">
                These columns were not used: <strong>{result.columns.leftOut.join(', ')}</strong>. If one of them holds something we need, pick it
                below and check the file again.
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {result.columns.leftOut.slice(0, 30).map((col) => {
                  const current = Object.entries(mapping).find(([, v]) => v === col)?.[0] || '';
                  return (
                    <label key={col} className={ru.label}>
                      {col}
                      <select
                        className={ru.select}
                        value={current}
                        onChange={(e) => {
                          const next = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== col));
                          if (e.target.value) next[e.target.value] = col;
                          setMapping(next);
                        }}
                      >
                        <option value="">Leave out</option>
                        {MAP_FIELDS.map(([k, t]) => (
                          <option key={k} value={k}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {result.rows.some((r) => r.errors.length) && (
            <ul className={ru.list}>
              {result.rows
                .filter((r) => r.errors.length)
                .slice(0, 200)
                .map((r) => (
                  <li key={r.line} className={ru.listItem}>
                    <strong>Line {r.line}</strong>
                    {r.admissionNumber ? ` (${r.admissionNumber}${r.name ? `, ${r.name}` : ''})` : ''}: {r.errors.join('; ')}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default RegistrarRecordsImport;
