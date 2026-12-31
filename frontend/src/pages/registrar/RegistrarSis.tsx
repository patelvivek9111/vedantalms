import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { registrarGet, registrarPost, registrarPatch } from './registrarApi';
import { useReportingTerm } from './useReportingTerm';
import { ru } from './registrarUi';
import { useRegistrarMode } from './useRegistrarMode';
import type { SisSubTab } from './registrarMode';
import { API_URL } from '../../config';
import { getMemoryAuthToken } from '../../utils/authToken';
import { valueText, words } from '../../utils/plainText';
import PlainFields from '../../components/common/PlainFields';

/** Soft cap — institutional CSVs are typically well under this. */
const MAX_CSV_UPLOAD_BYTES = 5 * 1024 * 1024;

function isCsvFilename(name: string): boolean {
  return String(name || '').trim().toLowerCase().endsWith('.csv');
}

/** Data rows ≈ non-empty lines minus header (rough preview for registrars). */
function estimateCsvDataRows(text: string): number {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\n|\r/)
    .filter((line) => line.trim().length > 0);
  if (lines.length <= 1) return 0;
  return lines.length - 1;
}

type SisTab = 'import' | 'inbox' | 'jobs' | 'export' | 'config' | 'health';

type SyncRow = {
  _id: string;
  batchId: string;
  entityType: string;
  externalKey: string;
  status: string;
  proposed?: Record<string, unknown>;
  current?: Record<string, unknown> | null;
  diff?: { created?: boolean; fields?: Record<string, { from: unknown; to: unknown }> };
  applyError?: string;
  overrideReason?: string;
};

type SisJob = {
  _id: string;
  jobType: string;
  batchId: string;
  status: string;
  stagedCount?: number;
  appliedCount?: number;
  rejectedCount?: number;
  createdAt?: string;
};

type SisConfig = {
  provider?: string;
  syncDirection?: string;
  schedule?: string;
  isSourceOfTruth?: boolean;
  credentialsRef?: string;
  fieldMappings?: {
    users?: Record<string, string>;
    sections?: Record<string, string>;
    enrollments?: Record<string, string>;
    grades?: Record<string, string>;
  };
  lastSyncAt?: string | null;
  lastSyncStatus?: string;
  lastSyncError?: string;
  isActive?: boolean;
  notes?: string;
};

type SisHealth = {
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string;
  errorRate?: number;
  consecutiveFailures?: number;
  openConflicts?: number;
  openErrors?: number;
  schedule?: string;
  provider?: string;
  credentialsConfigured?: boolean;
  adapter?: { id: string; label: string; capabilities?: { pull?: boolean; push?: boolean } };
  recentJobs?: SisJob[];
};

const DEFAULT_MAP_HINT = {
  users: 'sis_id←id, email←email, first_name←givenName, last_name←familyName',
  sections: 'sis_section_id←crn, course_code←catalogNbr, term_code←term',
  enrollments: 'sis_student_id←emplid, sis_section_id←crn, status←status',
  grades: 'sis_student_id←emplid, final_grade←grade',
};

function parseMappingLine(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(line || '').split(',')) {
    const [lms, sis] = part.split('←').map((s) => s.trim());
    if (lms && sis) out[lms] = sis;
  }
  return out;
}

function formatMappingLine(map?: Record<string, string>): string {
  if (!map || !Object.keys(map).length) return '';
  return Object.entries(map)
    .map(([lms, sis]) => `${lms}←${sis}`)
    .join(', ');
}

function downloadText(filename: string, text: string, mime = 'text/csv') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function RegistrarSis() {
  const { flags, isSchool } = useRegistrarMode();
  const [tab, setTab] = useState<SisTab>('import');
  const [kind, setKind] = useState<'users' | 'sections' | 'enrollments' | 'roster'>('users');
  const [csvText, setCsvText] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [csvRowCount, setCsvRowCount] = useState<number | null>(null);
  const [showPasteCsv, setShowPasteCsv] = useState(false);
  const [csvFileError, setCsvFileError] = useState('');
  const [csvFileWarning, setCsvFileWarning] = useState('');
  const [csvDragOver, setCsvDragOver] = useState(false);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [inbox, setInbox] = useState<SyncRow[]>([]);
  const [jobs, setJobs] = useState<SisJob[]>([]);
  const [batchId, setBatchId] = useState('');
  const [term, setTerm] = useState('Fall');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  useReportingTerm((nextTerm, nextYear) => {
    setTerm(nextTerm);
    setYear(nextYear);
  });
  const [config, setConfig] = useState<SisConfig | null>(null);
  const [health, setHealth] = useState<SisHealth | null>(null);
  const [mapDraft, setMapDraft] = useState({
    users: '',
    sections: '',
    enrollments: '',
    grades: '',
  });
  const [conflictRow, setConflictRow] = useState<SyncRow | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  const loadInbox = async () => {
    const res = await registrarGet<{ data: SyncRow[] }>('/api/registrar/sis/staging', {
      inbox: 1,
      batchId: batchId || undefined,
    });
    setInbox(res.data || []);
  };

  const loadJobs = async () => {
    const res = await registrarGet<{ data: SisJob[] }>('/api/registrar/sis/jobs');
    setJobs(res.data || []);
  };

  const loadConfig = async () => {
    const res = await registrarGet<{ data: SisConfig }>('/api/registrar/sis/config');
    const cfg = res.data || null;
    setConfig(cfg);
    if (cfg?.fieldMappings) {
      setMapDraft({
        users: formatMappingLine(cfg.fieldMappings.users),
        sections: formatMappingLine(cfg.fieldMappings.sections),
        enrollments: formatMappingLine(cfg.fieldMappings.enrollments),
        grades: formatMappingLine(cfg.fieldMappings.grades),
      });
    }
  };

  const loadHealth = async () => {
    const res = await registrarGet<{ data: SisHealth }>('/api/registrar/sis/health');
    setHealth(res.data || null);
  };

  useEffect(() => {
    if (tab === 'inbox') void loadInbox().catch(() => setInbox([]));
    if (tab === 'jobs') void loadJobs().catch(() => setJobs([]));
    if (tab === 'config') void loadConfig().catch(() => setConfig(null));
    if (tab === 'health') void loadHealth().catch(() => setHealth(null));
  }, [tab]);

  const clearCsvFileMeta = () => {
    setCsvFileName('');
    setCsvRowCount(null);
    setCsvFileError('');
    setCsvFileWarning('');
  };

  const applyCsvText = (text: string, fileName = '') => {
    const normalized = String(text || '').replace(/^\uFEFF/, '');
    setCsvText(normalized);
    setCsvFileName(fileName);
    setCsvRowCount(fileName ? estimateCsvDataRows(normalized) : null);
  };

  const loadCsvFile = (file: File | null | undefined) => {
    setCsvFileError('');
    setCsvFileWarning('');
    if (!file) return;

    if (!isCsvFilename(file.name)) {
      setCsvFileError('Please choose a .csv file.');
      return;
    }
    if (file.size > MAX_CSV_UPLOAD_BYTES) {
      setCsvFileError(
        `This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Upload files under 5 MB, or split the CSV.`
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setCsvFileWarning('Large CSV — the browser may take a moment to load it into the staging form.');
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text.trim()) {
        setCsvFileError('That CSV file looks empty.');
        clearCsvFileMeta();
        setCsvText('');
        return;
      }
      applyCsvText(text, file.name);
      setCsvFileError('');
    };
    reader.onerror = () => {
      setCsvFileError('Could not read that file. Try again or paste the CSV text instead.');
      clearCsvFileMeta();
    };
    reader.readAsText(file);
  };

  const stageImport = async () => {
    setError('');
    setMessage('');
    setCsvFileError('');
    if (!String(csvText || '').trim()) {
      setCsvFileError('Add a CSV file or paste CSV text before staging.');
      return;
    }
    try {
      const res = await registrarPost<{ data: { batchId: string; staged: number } }>(
        `/api/registrar/sis/import/${kind}`,
        { csvText, provider: 'csv' }
      );
      if (!res.data?.staged) {
        setCsvFileError(`No ${kind} rows were found. The first line must hold the column names, as in the template.`);
        return;
      }
      setMessage(`Staged ${res.data.staged} ${kind} rows (batch ${res.data.batchId})`);
      setBatchId(res.data?.batchId || '');
      setTab('inbox');
      await loadInbox();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Import failed'
      );
    }
  };

  const approveRow = async (id: string, conflict: boolean) => {
    if (conflict) {
      const row = inbox.find((r) => r._id === id) || null;
      setConflictRow(row);
      setOverrideReason('');
      return;
    }
    setError('');
    try {
      await registrarPatch(`/api/registrar/sis/staging/${id}`, { status: 'approved' });
      await loadInbox();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Approve failed'
      );
    }
  };

  const confirmConflictOverride = async () => {
    if (!conflictRow) return;
    if (overrideReason.trim().length < 8) {
      setError('Override reason must be at least 8 characters');
      return;
    }
    setError('');
    try {
      await registrarPatch(`/api/registrar/sis/staging/${conflictRow._id}`, {
        status: 'approved',
        overrideReason: overrideReason.trim(),
      });
      setConflictRow(null);
      setOverrideReason('');
      await loadInbox();
      setMessage('Conflict overridden with audit reason');
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Override failed'
      );
    }
  };

  const rejectRow = async (id: string) => {
    await registrarPatch(`/api/registrar/sis/staging/${id}`, { status: 'rejected' });
    await loadInbox();
  };

  const applyBatch = async () => {
    if (!batchId) {
      setError('Set a batch ID first (from import or filter)');
      return;
    }
    setError('');
    try {
      const res = await registrarPost<{ data: { applied: number; rejected: number } }>(
        '/api/registrar/sis/apply',
        { batchId, approvePending: true }
      );
      setMessage(`Applied ${res.data?.applied ?? 0}, rejected ${res.data?.rejected ?? 0}`);
      await loadInbox();
      await loadJobs();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Apply failed'
      );
    }
  };

  const retryBatch = async () => {
    if (!batchId) {
      setError('Set a batch ID to retry');
      return;
    }
    setError('');
    try {
      const res = await registrarPost<{ data: { applied: number; rejected: number } }>(
        `/api/registrar/sis/batches/${encodeURIComponent(batchId)}/retry`,
        { approvePending: true }
      );
      setMessage(`Retry applied ${res.data?.applied ?? 0}, rejected ${res.data?.rejected ?? 0}`);
      await loadInbox();
      await loadJobs();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Retry failed'
      );
    }
  };

  const exportGrades = async () => {
    setError('');
    try {
      const token = getMemoryAuthToken();
      const url = `${API_URL}/api/registrar/sis/grades/export?term=${encodeURIComponent(term)}&year=${year}&format=csv`;
      const res = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'text',
        transformResponse: [(d) => d],
      });
      let csv = typeof res.data === 'string' ? res.data : '';
      if (csv.startsWith('{')) {
        const parsed = JSON.parse(csv);
        csv = parsed.data?.csvText || '';
      }
      downloadText(`grades-${term}-${year}.csv`, csv);
      setMessage(`Downloaded grades.csv for ${term} ${year}`);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data
          ? typeof err.response.data === 'string'
            ? err.response.data
            : String((err.response.data as { message?: string }).message || 'Export failed')
          : 'Export failed'
      );
    }
  };

  const saveConfig = async () => {
    if (!config) return;
    const fieldMappings = {
      users: parseMappingLine(mapDraft.users),
      sections: parseMappingLine(mapDraft.sections),
      enrollments: parseMappingLine(mapDraft.enrollments),
      grades: parseMappingLine(mapDraft.grades),
    };
    await axios.put(
      `${API_URL}/api/registrar/sis/config`,
      { ...config, fieldMappings },
      { headers: { Authorization: `Bearer ${getMemoryAuthToken()}` } }
    );
    setMessage('SIS config saved');
    await loadConfig();
  };

  const runSyncNow = async (dryRun: boolean) => {
    setSyncBusy(true);
    setError('');
    try {
      const res = await registrarPost<{ data: { ok?: boolean; batchIds?: string[]; message?: string } }>(
        '/api/registrar/sis/sync/run',
        {
          dryRun,
          direction: config?.syncDirection || 'import',
          term,
          year: Number(year),
        }
      );
      setMessage(
        dryRun
          ? `Dry-run sync finished (${res.data?.message || 'ok'})`
          : `Sync finished — batches: ${(res.data?.batchIds || []).join(', ') || 'none'}`
      );
      await loadConfig();
      await loadHealth();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Sync failed'
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const applyPreset = async () => {
    if (!config?.provider) return;
    try {
      const res = await registrarGet<{
        data: { id: string; mappings: Record<string, Record<string, string>> }[];
      }>('/api/registrar/sis/mapping-presets');
      const preset = (res.data || []).find((p) => p.id === config.provider);
      if (!preset?.mappings) {
        setMessage('No preset for this provider');
        return;
      }
      setMapDraft({
        users: formatMappingLine(preset.mappings.users),
        sections: formatMappingLine(preset.mappings.sections),
        enrollments: formatMappingLine(preset.mappings.enrollments),
        grades: formatMappingLine(preset.mappings.grades),
      });
      setMessage(`Loaded ${preset.id} field-mapping preset — save config to keep`);
    } catch {
      setError('Could not load mapping presets');
    }
  };

  const placeholders: Record<typeof kind, string> = {
    users: 'sis_id,email,first_name,last_name,role,student_id,program\nS001,stu@school.edu,Ada,Lovelace,student,ADM1,CS',
    sections:
      'sis_section_id,course_code,term_code,section,instructor_email,max_enrollment,title\nSEC1,CS101,FALL26,1,teach@school.edu,40,Intro CS',
    enrollments:
      'sis_enrollment_id,sis_section_id,sis_student_id,role,status\nE1,SEC1,S001,student,active',
    roster:
      'student_id,first_name,middle_name,last_name\n12345678,John,Michael,Smith\n87654321,Ada,,Lovelace',
  };

  const allTabs: { id: SisTab; label: string }[] = [
    { id: 'import', label: 'Import' },
    { id: 'inbox', label: 'Staging inbox' },
    { id: 'jobs', label: 'Sync history' },
    { id: 'export', label: 'Export grades' },
    { id: 'health', label: 'Health' },
    { id: 'config', label: 'Config' },
  ];
  const tabs = allTabs.filter((t) => flags.sisTabs.includes(t.id as SisSubTab));

  useEffect(() => {
    if (!flags.sisTabs.includes(tab)) {
      setTab(flags.sisTabs[0] || 'import');
    }
  }, [flags.sisTabs, tab]);

  return (
    <div className={`${ru.page} max-w-4xl`}>
      <p className={ru.muted}>
        {isSchool
          ? 'CSV import/export for school rosters and grades. Live connectors optional if your board/SIS partner is connected.'
          : 'CSV-first SIS pipeline with live connectors (custom REST, Banner, PeopleSoft, Fedena). Stage → review → apply; schedule via worker:sis-sync.'}
      </p>

      <div className={ru.tabRow}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={tab === t.id ? ru.tabActive : ru.tab}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className={ru.alertError}>{error}</div>
      )}
      {message && (
        <div className={ru.alertOk}>
          {message}
        </div>
      )}

      {conflictRow && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className={`${ru.card} max-w-lg w-full space-y-3`}>
            <h3 className="font-medium text-sm">Override SIS conflict</h3>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {words(conflictRow.entityType)} · {conflictRow.externalKey}. Approving overwrites LMS values with
              proposed SIS data. Provide an audit reason (min 8 characters).
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-gray-50 dark:bg-gray-950 p-2 rounded overflow-auto max-h-40">
                <p className="mb-1 font-semibold">Current</p>
                <PlainFields data={conflictRow.current} empty="No record yet." />
              </div>
              <div className="bg-gray-50 dark:bg-gray-950 p-2 rounded overflow-auto max-h-40">
                <p className="mb-1 font-semibold">Proposed</p>
                <PlainFields data={conflictRow.proposed} />
              </div>
            </div>
            <textarea
              className={`${ru.textarea} min-h-[72px] text-sm font-sans`}
              placeholder="Why is this override safe? (required)"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={ru.btnSecondary}
                onClick={() => setConflictRow(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={ru.btnDanger}
                onClick={() => void confirmConflictOverride()}
              >
                Confirm override
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'import' && (
        <section className="space-y-3">
          <label className={ru.label}>
            File type
            <select
              className={ru.select}
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              <option value="users">users.csv</option>
              <option value="sections">sections.csv</option>
              <option value="enrollments">enrollments.csv</option>
              <option value="roster">roster.csv</option>
            </select>
          </label>

          <div className="space-y-2">
            <p className={ru.label}>CSV file</p>
            <div
              onDragEnter={(e) => {
                e.preventDefault();
                setCsvDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setCsvDragOver(true);
              }}
              onDragLeave={() => setCsvDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setCsvDragOver(false);
                loadCsvFile(e.dataTransfer.files?.[0]);
              }}
              className={`rounded-xl border border-dashed px-4 py-6 text-center transition ${
                csvDragOver
                  ? 'border-blue-500 bg-blue-50/80 dark:border-blue-400 dark:bg-blue-950/30'
                  : 'border-gray-300 bg-gray-50/60 dark:border-gray-600 dark:bg-gray-900/40'
              }`}
            >
              <p className="text-sm font-medium text-gray-800 dark:text-gray-100">
                Drop a .csv file here, or browse
              </p>
              <p className={`${ru.muted} mt-1 text-xs`}>
                Loads into the same staging flow as paste. Max 5 MB.
              </p>
              <button
                type="button"
                className={`${ru.btnSecondary} mt-3`}
                onClick={() => csvFileInputRef.current?.click()}
              >
                Choose CSV file
              </button>
              <input
                ref={csvFileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  loadCsvFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            {csvFileName && (
              <p className={`${ru.alertInfo} text-sm`}>
                Loaded <span className="font-medium">{csvFileName}</span>
                {csvRowCount != null ? (
                  <>
                    {' '}
                    · ~{csvRowCount.toLocaleString()} data row{csvRowCount === 1 ? '' : 's'}
                    (excluding header)
                  </>
                ) : null}
              </p>
            )}
            {csvFileWarning && <div className={ru.alertInfo}>{csvFileWarning}</div>}
            {csvFileError && <div className={ru.alertError}>{csvFileError}</div>}
          </div>

          <div>
            <button
              type="button"
              className={ru.link}
              onClick={() => setShowPasteCsv((open) => !open)}
            >
              {showPasteCsv ? 'Hide paste CSV text' : 'or paste CSV text instead'}
            </button>
            {showPasteCsv && (
              <textarea
                className={`${ru.textarea} mt-2 min-h-[160px]`}
                value={csvText}
                onChange={(e) => {
                  const next = e.target.value;
                  setCsvText(next);
                  if (csvFileName) {
                    setCsvRowCount(estimateCsvDataRows(next));
                  }
                }}
                placeholder={placeholders[kind]}
              />
            )}
            {!showPasteCsv && csvText.trim() && !csvFileName && (
              <p className={`${ru.muted} mt-1 text-xs`}>
                Paste buffer has content ({estimateCsvDataRows(csvText).toLocaleString()} data rows).
                Open paste to edit.
              </p>
            )}
          </div>

          <button type="button" onClick={() => void stageImport()} className={ru.btnPrimary}>
            Stage import
          </button>
        </section>
      )}

      {tab === 'inbox' && (
        <section className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2 items-end">
            <label>
              Batch ID
              <input
                className={ru.input}
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
              />
            </label>
            <button type="button" className={ru.btnSecondary} onClick={() => void loadInbox()}>
              Refresh
            </button>
            <button type="button" className={ru.btnPrimary} onClick={() => void applyBatch()}>
              Apply batch
            </button>
            <button type="button" className={ru.btnSecondary} onClick={() => void retryBatch()}>
              Retry failed
            </button>
          </div>
          <ul className={ru.list}>
            {inbox.map((row) => {
              const proposed = row.proposed || {};
              const rosterSummary =
                row.entityType === 'roster'
                  ? [
                      [proposed.firstName, proposed.middleName, proposed.lastName]
                        .filter((p) => p != null && String(p).trim() !== '')
                        .join(' '),
                      proposed.studentId ? `ID ${String(proposed.studentId)}` : '',
                      proposed.status ? words(proposed.status) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : '';
              return (
              <li key={row._id} className="px-3 py-2 space-y-1">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>
                    <strong>{words(row.entityType)}</strong> · {row.externalKey} · {words(row.status)}
                    {row.applyError ? ` · ${row.applyError}` : ''}
                  </span>
                  {(row.status === 'pending' || row.status === 'conflict') && (
                    <span className="flex gap-2">
                      <button
                        type="button"
                        className={ru.link}
                        onClick={() => void approveRow(row._id, row.status === 'conflict')}
                      >
                        Approve{row.status === 'conflict' ? ' (override…)' : ''}
                      </button>
                      <button type="button" className="text-red-600" onClick={() => void rejectRow(row._id)}>
                        Reject
                      </button>
                    </span>
                  )}
                </div>
                {rosterSummary && (
                  <div className="text-xs text-gray-600 dark:text-gray-400">{rosterSummary}</div>
                )}
                {row.diff?.fields && Object.keys(row.diff.fields).length > 0 && (
                  <ul className="text-xs bg-gray-50 dark:bg-gray-900 p-2 rounded break-words">
                    {Object.entries(row.diff.fields as Record<string, { from?: unknown; to?: unknown }>).map(([k, c]) => (
                      <li key={k}>
                        {words(k)}: {valueText(c?.from)} → {valueText(c?.to)}
                      </li>
                    ))}
                  </ul>
                )}
                {row.diff?.created && <div className="text-xs text-gray-500">New record (create on apply)</div>}
              </li>
              );
            })}
            {!inbox.length && <li className={ru.empty}>No staging rows.</li>}
          </ul>
        </section>
      )}

      {tab === 'jobs' && (
        <ul className={ru.list}>
          {jobs.map((j) => (
            <li key={j._id} className="px-3 py-2">
              {words(j.jobType)} · batch {j.batchId} · {words(j.status)} · staged {j.stagedCount ?? 0} · applied{' '}
              {j.appliedCount ?? 0} · rejected {j.rejectedCount ?? 0} ·{' '}
              {j.createdAt ? new Date(j.createdAt).toLocaleString() : ''}
            </li>
          ))}
          {!jobs.length && <li className={ru.empty}>No SIS jobs yet.</li>}
        </ul>
      )}

      {tab === 'export' && (
        <section className={`${ru.card} space-y-3`}>
          <p className={ru.muted}>
            Export FINALIZED/AMENDED snapshots as grades.csv. Live connectors also POST when dry-run is
            off.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              Term
              <input
                className={ru.input}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Year
              <input
                type="number"
                className={ru.input}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
          </div>
          <button type="button" className={ru.btnPrimary} onClick={() => void exportGrades()}>
            Download grades.csv
          </button>
        </section>
      )}

      {tab === 'health' && (
        <section className={`${ru.card} space-y-3 text-sm`}>
          <button type="button" className={ru.btnSecondary} onClick={() => void loadHealth()}>
            Refresh health
          </button>
          {health ? (
            <dl className="grid grid-cols-2 gap-2">
              <div>
                <dt className="text-xs text-gray-500">Provider</dt>
                <dd>{words(health.provider)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Schedule</dt>
                <dd>{words(health.schedule)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Last sync</dt>
                <dd>{health.lastSyncAt ? new Date(health.lastSyncAt).toLocaleString() : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Last status</dt>
                <dd>{words(health.lastSyncStatus) || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Error rate (last 20)</dt>
                <dd>{health.errorRate ?? 0}%</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Consecutive failures</dt>
                <dd>{health.consecutiveFailures ?? 0}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Open conflicts</dt>
                <dd>{health.openConflicts ?? 0}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Open errors</dt>
                <dd>{health.openErrors ?? 0}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-gray-500">No health data.</p>
          )}
          {health?.lastSyncError ? (
            <p className="text-red-700 text-xs">{health.lastSyncError}</p>
          ) : null}
        </section>
      )}

      {tab === 'config' && config && (
        <section className={`${ru.card} space-y-3 text-sm`}>
          <label className="block">
            Provider
            <select
              className={ru.input}
              value={config.provider || 'csv'}
              onChange={(e) => setConfig({ ...config, provider: e.target.value })}
            >
              <option value="csv">csv (manual fallback)</option>
              <option value="custom_rest">custom_rest</option>
              <option value="banner">banner</option>
              <option value="peoplesoft">peoplesoft</option>
              <option value="fedena">fedena</option>
            </select>
          </label>
          <label className="block">
            Base URL / credentialsRef
            <input
              className={`${ru.input} font-mono`}
              value={config.credentialsRef || ''}
              onChange={(e) => setConfig({ ...config, credentialsRef: e.target.value })}
              placeholder="https://sis.example.edu/api/v1"
            />
          </label>
          <label className="block">
            Sync direction
            <select
              className={ru.input}
              value={config.syncDirection || 'bidirectional'}
              onChange={(e) => setConfig({ ...config, syncDirection: e.target.value })}
            >
              <option value="import">import</option>
              <option value="export">export</option>
              <option value="bidirectional">bidirectional</option>
            </select>
          </label>
          <label className="block">
            Schedule
            <select
              className={ru.input}
              value={config.schedule || 'manual'}
              onChange={(e) => setConfig({ ...config, schedule: e.target.value })}
            >
              <option value="manual">manual</option>
              <option value="hourly">hourly (worker:sis-sync)</option>
              <option value="nightly">nightly (worker:sis-sync)</option>
            </select>
          </label>
          <fieldset className={`${ru.cardMuted} space-y-2`}>
            <legend className="px-1 text-xs font-medium">Field mappings (LMS←SIS)</legend>
            <button type="button" className={`${ru.link} text-xs`} onClick={() => void applyPreset()}>
              Apply provider preset
            </button>
            {(['users', 'sections', 'enrollments', 'grades'] as const).map((entity) => (
              <label key={entity} className="block text-xs">
                {entity}
                <input
                  className={`${ru.input} font-mono`}
                  value={mapDraft[entity]}
                  onChange={(e) => setMapDraft({ ...mapDraft, [entity]: e.target.value })}
                  placeholder={DEFAULT_MAP_HINT[entity]}
                />
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(config.isSourceOfTruth)}
              onChange={(e) => setConfig({ ...config, isSourceOfTruth: e.target.checked })}
            />
            SIS is source of truth
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ru.btnPrimary} onClick={() => void saveConfig()}>
              Save config
            </button>
            <button
              type="button"
              disabled={syncBusy || config.provider === 'csv'}
              className="rounded border px-3 py-1.5 disabled:opacity-50"
              onClick={() => void runSyncNow(true)}
            >
              Dry-run sync
            </button>
            <button
              type="button"
              disabled={syncBusy || config.provider === 'csv'}
              className={`${ru.btnPrimary} disabled:opacity-50`}
              onClick={() => void runSyncNow(false)}
            >
              Run sync now
            </button>
          </div>
          {config.lastSyncAt && (
            <p className="text-xs text-gray-500">
              Last sync: {new Date(config.lastSyncAt).toLocaleString()} · {words(config.lastSyncStatus) || '—'}
              {config.lastSyncError ? ` · ${config.lastSyncError}` : ''}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export default RegistrarSis;
