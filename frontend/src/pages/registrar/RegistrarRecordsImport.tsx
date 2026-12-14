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

export function RegistrarRecordsImport({ onDone }: { onDone: () => void }) {
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (dryRun: boolean) => {
    setBusy(true);
    setError('');
    try {
      const res = await registrarPost<{ data: ImportResult }>('/api/sis/students/import', { csvText, dryRun });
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
