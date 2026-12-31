import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { registrarGet, registrarPost, registrarPatch, downloadPdfBase64, downloadRegistrarJobFile } from './registrarApi';
import { ru } from './registrarUi';
import { useReportingTerm } from './useReportingTerm';
import { StudentAccountPicker, type AccountMatch } from './OfficePickers';
import { words } from '../../utils/plainText';

type Tab = 'issue' | 'requests' | 'bulk';

type IssueHistory = {
  _id: string;
  term: string;
  year: number;
  transcriptHash?: string;
  verifyUrl?: string;
  issuedAt?: string;
  createdAt?: string;
};

type TranscriptRequest = {
  _id: string;
  term: string;
  year: number;
  type: string;
  status: string;
  studentId?: { _id: string; firstName?: string; lastName?: string; email?: string };
  requestedAt?: string;
};

type CourseTerm = { term: string; year: number };

const TERM_OPTIONS = ['Academic Year', 'Fall', 'Spring', 'Summer', 'Winter', 'Term 1', 'Term 2'];

export function RegistrarTranscripts() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>('issue');
  const [studentId, setStudentId] = useState(params.get('studentId') || '');
  // Opened from a student's page (?studentId=) the student is already chosen; otherwise staff search by name.
  const [student, setStudent] = useState<AccountMatch | null>(params.get('studentId') ? { _id: params.get('studentId') as string, firstName: 'Loading…' } : null);
  const [term, setTerm] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  useReportingTerm((next) => setTerm((chosen) => chosen || next));
  const [studentTerms, setStudentTerms] = useState<CourseTerm[]>([]);
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState<IssueHistory[]>([]);
  const [requests, setRequests] = useState<TranscriptRequest[]>([]);
  const [bulkPreview, setBulkPreview] = useState<{
    ready?: number;
    blocked?: number;
    rows?: Array<{ studentId: string; ok: boolean; message?: string }>;
  } | null>(null);
  const [bulkJobId, setBulkJobId] = useState('');
  const [bulkJobStatus, setBulkJobStatus] = useState('');
  const [bulkDownloadToken, setBulkDownloadToken] = useState('');
  const [bulkFileName, setBulkFileName] = useState('');
  const [requestType, setRequestType] = useState('official');

  const applyStudentTerms = (terms: CourseTerm[], preferMatch = true) => {
    setStudentTerms(terms);
    if (!terms.length || !preferMatch) return;
    const match = terms.find((t) => t.term === term && Number(t.year) === Number(year));
    if (!match) {
      setTerm(terms[0].term);
      setYear(String(terms[0].year));
    }
  };

  const loadStudentTerms = async (id: string) => {
    if (!id) {
      setStudentTerms([]);
      return;
    }
    try {
      const res = await registrarGet<{ data: CourseTerm[] }>(`/api/registrar/students/${id}/transcript-terms`);
      applyStudentTerms(res.data || []);
    } catch {
      setStudentTerms([]);
    }
  };

  useEffect(() => {
    const fromQuery = params.get('studentId');
    if (fromQuery) {
      setStudentId(fromQuery);
      registrarGet<{ data: { student?: AccountMatch } }>(`/api/registrar/students/${fromQuery}`)
        .then((r) => {
          const u = r.data?.student;
          setStudent(u && u.firstName ? { ...u, _id: fromQuery } : { _id: fromQuery, firstName: 'Chosen student' });
        })
        .catch(() => setStudent({ _id: fromQuery, firstName: 'Chosen student' }));
      void loadStudentTerms(fromQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const loadRequests = async () => {
    try {
      const res = await registrarGet<{ data: TranscriptRequest[] }>(
        '/api/registrar/transcripts/requests'
      );
      setRequests(res.data || []);
    } catch {
      setRequests([]);
    }
  };

  const loadHistory = async () => {
    if (!studentId || !term || !year) return;
    try {
      const res = await registrarGet<{ data: IssueHistory[] }>(
        `/api/reports/transcript/issue-history/${studentId}`,
        { term, year: Number(year) }
      );
      setHistory(res.data || []);
    } catch {
      setHistory([]);
    }
  };

  const issue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await registrarPost<{
        data: {
          transcriptHash?: string;
          courseCount?: number;
          verifyUrl?: string;
          pdfBase64?: string;
        };
      }>('/api/registrar/transcripts/issue', {
        studentId: studentId.trim(),
        term: term.trim(),
        year: Number(year),
        notes: notes.trim() || undefined,
        type: requestType === 'unofficial' ? 'unofficial' : 'official',
      });
      const kind = requestType === 'unofficial' ? 'unofficial' : 'official';
      setMessage(
        `Issued ${kind} PDF (${res.data?.courseCount ?? 0} courses). Hash: ${
          res.data?.transcriptHash || 'n/a'
        }`
      );
      if (res.data?.pdfBase64) {
        downloadPdfBase64(
          res.data.pdfBase64,
          `${kind}-transcript-${term}-${year}-${(res.data.transcriptHash || '').slice(0, 8)}.pdf`
        );
      }
      await loadHistory();
    } catch (err: unknown) {
      const data = axios.isAxiosError(err) ? err.response?.data : null;
      const available = Array.isArray(data?.availableTerms) ? (data.availableTerms as CourseTerm[]) : [];
      if (available.length) applyStudentTerms(available, false);
      setError(data?.message ? String(data.message) : 'Issue failed');
    }
  };

  const createRequest = async () => {
    setError('');
    try {
      await registrarPost('/api/registrar/transcripts/requests', {
        studentId: studentId.trim(),
        term: term.trim(),
        year: Number(year),
        type: requestType,
        notes: notes.trim() || undefined,
      });
      setMessage('Request queued');
      setTab('requests');
      await loadRequests();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Request failed'
      );
    }
  };

  const fulfillRequest = async (id: string) => {
    setError('');
    try {
      const res = await registrarPost<{
        data: { pdfBase64?: string; transcriptHash?: string };
      }>(`/api/registrar/transcripts/requests/${id}/fulfill`, {});
      setMessage(`Request fulfilled. Hash: ${res.data?.transcriptHash || 'n/a'}`);
      if (res.data?.pdfBase64) {
        downloadPdfBase64(res.data.pdfBase64, `transcript-${(res.data.transcriptHash || '').slice(0, 8)}.pdf`);
      }
      await loadRequests();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Fulfill failed'
      );
    }
  };

  const rejectRequest = async (id: string) => {
    await registrarPatch(`/api/registrar/transcripts/requests/${id}`, {
      status: 'rejected',
      rejectionReason: 'Rejected by registrar',
    });
    await loadRequests();
  };

  const previewBulk = async () => {
    setError('');
    try {
      const res = await registrarPost<{ data: typeof bulkPreview & { ready: number } }>(
        '/api/registrar/transcripts/bulk/preview',
        { term: term.trim(), year: Number(year) }
      );
      setBulkPreview(res.data || null);
      setMessage(`Preview: ${res.data?.ready ?? 0} ready, ${res.data?.blocked ?? 0} blocked`);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Bulk preview failed'
      );
    }
  };

  const applyBulk = async () => {
    setError('');
    setBulkDownloadToken('');
    setBulkFileName('');
    try {
      const res = await registrarPost<{
        data: { jobId?: string; issued?: number; failed?: number; toIssue?: number };
      }>('/api/registrar/transcripts/bulk', {
        term: term.trim(),
        year: Number(year),
        async: true,
      });
      if (res.data?.jobId) {
        setBulkJobId(String(res.data.jobId));
        setBulkJobStatus('pending');
        setMessage(`Bulk issue job queued (${res.data.toIssue || 0} students). Poll for ZIP when complete.`);
      } else {
        setMessage(`Issued ${res.data?.issued ?? 0}, failed ${res.data?.failed ?? 0}`);
      }
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Bulk issue failed'
      );
    }
  };

  const refreshBulkJob = async () => {
    if (!bulkJobId) return;
    try {
      const res = await registrarGet<{
        data: {
          status: string;
          progress?: { completed: number; total: number };
          hasDownload?: boolean;
          downloadToken?: string;
          fileName?: string;
          result?: { zip?: { downloadToken?: string; fileName?: string; pdfCount?: number } };
        };
      }>(`/api/registrar/jobs/${bulkJobId}`);
      setBulkJobStatus(res.data?.status || '');
      const token = res.data?.downloadToken || res.data?.result?.zip?.downloadToken || '';
      const name = res.data?.fileName || res.data?.result?.zip?.fileName || 'transcripts-bulk.zip';
      if (token) {
        setBulkDownloadToken(token);
        setBulkFileName(name);
      }
      const p = res.data?.progress;
      setMessage(
        `Bulk job ${words(res.data?.status).toLowerCase()}${p ? ` · ${p.completed}/${p.total}` : ''}${
          res.data?.hasDownload ? ' · ZIP ready' : ''
        }`
      );
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Could not refresh bulk job'
      );
    }
  };

  const downloadBulkZip = async () => {
    if (!bulkJobId || !bulkDownloadToken) return;
    try {
      await downloadRegistrarJobFile(bulkJobId, bulkDownloadToken, bulkFileName || 'transcripts-bulk.zip');
      setMessage('ZIP download started');
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'ZIP download failed'
      );
    }
  };

  useEffect(() => {
    if (tab === 'requests') void loadRequests();
  }, [tab]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'issue', label: 'Issue' },
    { id: 'requests', label: 'Requests' },
    { id: 'bulk', label: 'Bulk' },
  ];

  return (
    <div className={`${ru.page} max-w-3xl`}>
      <p className={ru.muted}>
        Official transcripts use FINALIZED/AMENDED grades only. PDFs include a QR verification link.
        Transcript holds block issuance.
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

      {tab === 'issue' && (
        <form onSubmit={issue} className={`${ru.card} grid gap-3`}>
          <StudentAccountPicker
            label="Student"
            picked={student}
            required
            onPick={(st) => {
              setStudent(st);
              setStudentId(st?._id || '');
              void loadStudentTerms(st?._id || '');
            }}
          />
          {studentTerms.length > 0 && (
            <p className={ru.muted}>
              Courses on file for:{' '}
              {studentTerms.map((t) => (
                <button
                  key={`${t.term}-${t.year}`}
                  type="button"
                  className={`${ru.pill} mr-1 mb-1`}
                  onClick={() => {
                    setTerm(t.term);
                    setYear(String(t.year));
                    setError('');
                  }}
                >
                  {t.term} {t.year}
                </button>
              ))}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className={ru.label}>
              Term
              <select className={ru.select} value={term} onChange={(e) => setTerm(e.target.value)} required>
                {[...new Set([...TERM_OPTIONS, ...studentTerms.map((t) => t.term), term].filter(Boolean))].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className={ru.label}>
              Year
              <input
                type="number"
                className={ru.input}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                required
              />
            </label>
          </div>
          <label className={ru.label}>
            Request type
            <select
              className={ru.select}
              value={requestType}
              onChange={(e) => setRequestType(e.target.value)}
            >
              <option value="official">Official transcript (needs finalized grades)</option>
              <option value="unofficial">Unofficial (current marks OK)</option>
              <option value="bonafide">Bonafide certificate</option>
              <option value="migration_tc">Transfer / migration TC</option>
            </select>
          </label>
          <label className={ru.label}>
            Notes (optional)
            <input
              className={ru.input}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className={ru.btnPrimary}
              disabled={requestType !== 'official' && requestType !== 'unofficial'}
            >
              {requestType === 'unofficial' ? 'Issue unofficial PDF' : 'Issue official PDF'}
            </button>
            <button
              type="button"
              className={ru.btnSecondary}
              onClick={() => void createRequest()}
            >
              Queue request
            </button>
            <button
              type="button"
              className={ru.btnSecondary}
              onClick={() => void loadHistory()}
            >
              Load history
            </button>
          </div>
        </form>
      )}

      {tab === 'issue' && history.length > 0 && (
        <ul className={ru.list}>
          {history.map((h) => (
            <li key={h._id} className="px-3 py-2">
              {h.term} {h.year} ·{' '}
              <code className="text-xs">{(h.transcriptHash || '').slice(0, 12)}…</code>
              {h.verifyUrl ? (
                <>
                  {' '}
                  ·{' '}
                  <a className={ru.link} href={h.verifyUrl} target="_blank" rel="noreferrer">
                    verify
                  </a>
                </>
              ) : null}{' '}
              · {new Date(h.issuedAt || h.createdAt || '').toLocaleString()}
            </li>
          ))}
        </ul>
      )}

      {tab === 'requests' && (
        <div className="space-y-3">
          <button type="button" className={ru.btnSecondary} onClick={() => void loadRequests()}>
            Refresh
          </button>
          <ul className={ru.list}>
            {requests.length === 0 && <li className="px-3 py-2 text-gray-500">No requests</li>}
            {requests.map((r) => (
              <li key={r._id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {r.studentId?.firstName} {r.studentId?.lastName} · {words(r.type)} · {r.term} {r.year} ·{' '}
                  <strong>{words(r.status)}</strong>
                </span>
                {(r.status === 'pending' || r.status === 'approved') && (
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className={`${ru.btnPrimary} px-2 py-1 text-xs`}
                      onClick={() => void fulfillRequest(r._id)}
                    >
                      Fulfill
                    </button>
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        className={`${ru.btnSecondary} px-2 py-1 text-xs`}
                        onClick={() => void rejectRequest(r._id)}
                      >
                        Reject
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'bulk' && (
        <div className={`${ru.card} space-y-3`}>
          <p className={ru.muted}>
            Preview graduating / enrolled students for the term, then queue a{' '}
            <code>transcript.bulk_issue</code> job. When complete, download all issued PDFs as a ZIP.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className={ru.label}>
              Term
              <input
                className={ru.input}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <label className={ru.label}>
              Year
              <input
                type="number"
                className={ru.input}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ru.btnSecondary} onClick={() => void previewBulk()}>
              Preview
            </button>
            <button
              type="button"
              className={ru.btnPrimary}
              onClick={() => void applyBulk()}
            >
              Queue bulk issue
            </button>
            {bulkJobId && (
              <button type="button" className={ru.btnSecondary} onClick={() => void refreshBulkJob()}>
                Refresh job ({bulkJobStatus || '…'})
              </button>
            )}
            {bulkDownloadToken && (
              <button
                type="button"
                className={ru.btnPrimary}
                onClick={() => void downloadBulkZip()}
              >
                Download ZIP
              </button>
            )}
          </div>
          {bulkPreview?.rows && (
            <ul className="max-h-48 overflow-auto text-xs divide-y border rounded">
              {bulkPreview.rows.slice(0, 50).map((r) => (
                <li key={r.studentId} className="px-2 py-1">
                  {r.studentId} · {r.ok ? 'ready' : r.message || 'blocked'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default RegistrarTranscripts;
