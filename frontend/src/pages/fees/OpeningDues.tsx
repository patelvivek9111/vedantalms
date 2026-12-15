import React, { useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { downloadCsv, registrarGet, registrarPost } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { fileToCsvText } from '../registrar/RegistrarRecordsImport';

type Row = { line: number; admissionNumber: string; name: string; amount: number; label: string; action: 'create' | 'skip' | 'error'; errors: string[] };
type Result = { dryRun: boolean; summary: { rows: number; create: number; skip: number; errors: number; total: number }; rows: Row[] };
const inr = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Bring in what students still owe from the old system, once, as bills under "Previous dues". */
export function OpeningDues() {
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (dryRun: boolean) => {
    setBusy(true);
    setError('');
    try {
      setResult((await registrarPost<{ data: Result }>('/api/fees/opening-dues/import', { csvText, dryRun })).data);
    } catch (err) {
      setError(errorMessage(err, 'Import failed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={ru.card} aria-label="Opening balances">
      <div className={ru.cardHead}>
        <h3 className={ru.cardTitle}>Dues from your old system</h3>
        <button
          type="button"
          className={ru.cardAction}
          onClick={async () => {
            try {
              downloadCsv('opening-dues-template.csv', String(await registrarGet<string>('/api/fees/opening-dues/template')));
            } catch {
              setError('Could not download the template');
            }
          }}
        >
          Download template
        </button>
      </div>
      <p className={`${ru.muted} mb-3`}>
        Moving from Fedena, Entab or a spreadsheet mid-year? Export the pending dues report and upload it: admission number, fee name, amount still owed in rupees, and due date. Each row
        becomes a bill under “Previous dues”. Uploading the same file again does not double anything.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={ru.btnSecondary}>
          Choose file
          <input
            type="file"
            accept=".csv,.xlsx,text/csv"
            className="sr-only"
            aria-label="Dues file"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setResult(null);
              setFileName(file.name);
              try {
                setCsvText(await fileToCsvText(file));
              } catch {
                setError('Could not read that file');
              }
            }}
          />
        </label>
        {fileName && <span className={ru.muted}>{fileName}</span>}
        <button type="button" className={ru.btnSecondary} disabled={!csvText || busy} onClick={() => void send(true)}>
          Check file
        </button>
        <button type="button" className={ru.btnPrimary} disabled={!result || !result.dryRun || busy || result.summary.create === 0} onClick={() => void send(false)}>
          Add the bills
        </button>
      </div>
      {error && <div className={`${ru.alertError} mt-3`}>{error}</div>}
      {result && (
        <div className="mt-3 space-y-2">
          <div className={result.dryRun ? ru.alertInfo : ru.alertOk}>
            {result.dryRun ? 'Ready: ' : 'Done: '}
            {result.summary.create} bills for {inr(result.summary.total)}
            {result.summary.skip ? `, ${result.summary.skip} already added before` : ''}
            {result.summary.errors ? `, ${result.summary.errors} rows with problems (skipped)` : ''}.
          </div>
          {result.rows.some((r) => r.errors.length) && (
            <ul className={ru.list}>
              {result.rows
                .filter((r) => r.errors.length)
                .slice(0, 200)
                .map((r) => (
                  <li key={r.line} className={ru.listItem}>
                    <strong>Line {r.line}</strong>
                    {r.admissionNumber ? ` (${r.admissionNumber})` : ''}: {r.errors.join('; ')}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default OpeningDues;
