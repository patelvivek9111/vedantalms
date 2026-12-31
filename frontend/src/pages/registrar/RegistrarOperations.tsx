import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useTab } from './useTab';
import { ru } from './registrarUi';
import { useAuth } from '../../contexts/AuthContext';
import { CoursePicker, StudentAccountChips, StudentAccountPicker, type AccountMatch, type CourseMatch } from './OfficePickers';
import {
  AcademicTerm,
  registrarAuthHeaders,
  registrarGet,
  registrarPatch,
  registrarPost,
  registrarUrl,
} from './registrarApi';
import { words } from '../../utils/plainText';

type Tab = 'summary' | 'enrollments' | 'bulk' | 'waitlist' | 'holds' | 'sis';

type Summary = { byStatus: { _id: string; count: number }[]; total: number };
type Hold = {
  _id: string;
  holdType: string;
  reason: string;
  isActive: boolean;
  studentId?: { firstName?: string; lastName?: string; email?: string; _id?: string };
};
type EnrollmentRow = {
  _id: string;
  status: string;
  enrollmentType?: string;
  studentId?: { firstName?: string; lastName?: string; email?: string; _id?: string };
  lmsCourseId?: { _id?: string; title?: string; catalog?: { courseCode?: string } };
  statusHistory?: { status: string; reason?: string; at?: string }[];
};
type SisRow = {
  _id: string;
  batchId: string;
  status: string;
  studentEmail?: string;
  courseCode?: string;
  applyError?: string;
};
type PreviewRow = {
  studentId?: string;
  courseId?: string;
  allowed: boolean;
  violations?: { code: string; message: string; overrideable?: boolean }[];
  warnings?: { code: string; message: string }[];
  student?: { email?: string; firstName?: string; lastName?: string };
  studentRef?: string;
  courseRef?: string;
};
type WaitlistEntry = {
  position?: number;
  student?: { _id?: string; firstName?: string; lastName?: string; email?: string };
};

/** The enrolment picked from the list, shown by name instead of its database ID. */
function EnrollmentChoice({ id, rows, onClear }: { id: string; rows: EnrollmentRow[]; onClear: () => void }) {
  const row = rows.find((r) => r._id === id);
  if (!id) return <p className="self-center text-xs text-gray-500">Pick an enrolment from the list below.</p>;
  const who = row ? `${row.studentId?.firstName || ''} ${row.studentId?.lastName || ''}`.trim() || row.studentId?.email || 'Student' : 'Chosen enrolment';
  const course = row ? `${row.lmsCourseId?.catalog?.courseCode ? `${row.lmsCourseId.catalog.courseCode} ` : ''}${row.lmsCourseId?.title || 'Course'}` : '';
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm dark:border-blue-900 dark:bg-blue-950/40">
      <span className="min-w-0 truncate">
        {who}
        {course ? ` · ${course}` : ''}
      </span>
      <button type="button" className={ru.link} onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

/** Enrollments / holds / SIS + R2 preview, CSV, transfer, waitlist, history. */
export function RegistrarOperations() {
  const { user } = useAuth();
  const canHolds = ['admin', 'registrar', 'platform_admin'].includes(user?.role || '');
  const canSis = canHolds;

  const [tab, setTab] = useTab<Tab>(['summary', 'enrollments', 'bulk', 'waitlist', ...(canHolds ? (['holds', 'sis'] as const) : [])], 'summary');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [termId, setTermId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [sisRows, setSisRows] = useState<SisRow[]>([]);
  const [sisCsv, setSisCsv] = useState('');
  const [bulkCourseId, setBulkCourseId] = useState('');
  const [bulkStudentIds, setBulkStudentIds] = useState('');
  const [bulkCourse, setBulkCourse] = useState<CourseMatch | null>(null);
  const [bulkStudents, setBulkStudents] = useState<AccountMatch[]>([]);
  const [transferTo, setTransferTo] = useState<CourseMatch | null>(null);
  const [waitlistCourse, setWaitlistCourse] = useState<CourseMatch | null>(null);
  const [holdStudent, setHoldStudent] = useState<AccountMatch | null>(null);
  const [bulkCsv, setBulkCsv] = useState('');
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [transferEnrollmentId, setTransferEnrollmentId] = useState('');
  const [transferToCourseId, setTransferToCourseId] = useState('');
  const [transferReason, setTransferReason] = useState('Section transfer');
  const [patchId, setPatchId] = useState('');
  const [patchStatus, setPatchStatus] = useState('dropped');
  const [patchReason, setPatchReason] = useState('');
  const [waitlistCourseId, setWaitlistCourseId] = useState('');
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [holdForm, setHoldForm] = useState({
    studentId: '',
    holdType: 'registration',
    reason: '',
    blocksTranscript: false,
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests: Promise<unknown>[] = [
        registrarGet<{ data: Summary }>('/api/registrar/reports/enrollment-summary'),
        registrarGet<{ data: AcademicTerm[] }>('/api/academic-structure/terms'),
      ];
      if (canHolds) {
        requests.push(registrarGet<{ data: Hold[] }>('/api/registrar/holds'));
      }
      const results = await Promise.all(requests);
      const sumRes = results[0] as { data: Summary };
      const termRes = results[1] as { data: AcademicTerm[] };
      setSummary(sumRes.data || null);
      const termList = termRes.data || [];
      setTerms(Array.isArray(termList) ? termList : []);
      setTermId((prev) => prev || termList[0]?._id || '');
      if (canHolds && results[2]) {
        setHolds((results[2] as { data: Hold[] }).data || []);
      }
    } catch (err: unknown) {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Failed to load registrar data';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [canHolds]);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  const loadEnrollments = async (id: string, status = statusFilter) => {
    if (!id) return;
    const res = await registrarGet<{ data: EnrollmentRow[] }>(`/api/registrar/terms/${id}/enrollments`, {
      status: status === 'all' ? undefined : status,
    });
    setEnrollments(res.data || []);
  };

  const loadSis = async () => {
    const res = await registrarGet<{ data: SisRow[] }>('/api/registrar/sis/staging');
    setSisRows(res.data || []);
  };

  useEffect(() => {
    if ((tab === 'enrollments' || tab === 'bulk') && termId) void loadEnrollments(termId);
    if (tab === 'sis' && canSis) void loadSis();
  }, [tab, termId, canSis, statusFilter]);

  const releaseHold = async (id: string) => {
    await registrarPost(`/api/registrar/holds/${id}/release`, {});
    await loadCore();
  };

  const placeHold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdForm.studentId) return setError('Choose a student first.');
    await registrarPost('/api/registrar/holds', holdForm);
    setHoldForm({ studentId: '', holdType: 'registration', reason: '', blocksTranscript: false });
    setHoldStudent(null);
    setMessage('Hold placed');
    await loadCore();
  };

  const runPreview = async () => {
    setError('');
    setMessage('');
    try {
      const body = bulkCsv.trim()
        ? { csv: bulkCsv }
        : {
            courseId: bulkCourseId,
            studentIds: bulkStudentIds
              .split(/[\s,]+/)
              .map((s) => s.trim())
              .filter(Boolean),
          };
      const res = await registrarPost<{ data: { results: PreviewRow[]; allowed: number; blocked: number } }>(
        '/api/registrar/enrollments/preview',
        body
      );
      setPreview(res.data?.results || []);
      setMessage(`Preview: ${res.data?.allowed || 0} allowed, ${res.data?.blocked || 0} blocked`);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Preview failed'
      );
    }
  };

  const bulkEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const body: Record<string, unknown> = bulkCsv.trim()
        ? { csv: bulkCsv }
        : {
            courseId: bulkCourseId,
            studentIds: bulkStudentIds
              .split(/[\s,]+/)
              .map((s) => s.trim())
              .filter(Boolean),
          };
      if (override) {
        body.override = true;
        body.overrideReason = overrideReason;
      }
      const res = await registrarPost<{
        data: {
          enrolled?: number;
          failed?: number;
          skipped?: number;
          jobId?: string;
          async?: boolean;
          toEnroll?: number;
          status?: string;
        };
      }>('/api/registrar/enrollments/bulk', body);
      if (res.data?.jobId) {
        setMessage(
          `Bulk enroll queued as job ${res.data.jobId} (${res.data.toEnroll || 0} rows, status ${res.data.status || 'pending'}). Poll GET /api/registrar/jobs/:jobId.`
        );
      } else {
        setMessage(
          `Bulk enroll: ${res.data?.enrolled || 0} ok, ${res.data?.skipped || 0} skipped, ${
            res.data?.failed || 0
          } failed`
        );
      }
      if (termId) await loadEnrollments(termId);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Bulk enroll failed'
      );
    }
  };

  const doTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!transferEnrollmentId || !transferToCourseId) return setError('Pick an enrolment from the list and the course to move it to.');
    try {
      await registrarPost(`/api/registrar/enrollments/${transferEnrollmentId}/transfer`, {
        toCourseId: transferToCourseId,
        reason: transferReason,
      });
      setMessage('Transfer complete');
      if (termId) await loadEnrollments(termId);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Transfer failed'
      );
    }
  };

  const doPatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!patchId) return setError('Pick an enrolment from the list first.');
    try {
      await registrarPatch(`/api/registrar/enrollments/${patchId}`, {
        status: patchStatus,
        reason: patchReason,
      });
      setMessage('Enrollment updated');
      if (termId) await loadEnrollments(termId);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Update failed'
      );
    }
  };

  const loadWaitlist = async () => {
    if (!waitlistCourseId) return;
    const res = await registrarGet<{ data: { waitlist: WaitlistEntry[] } }>(
      `/api/registrar/courses/${waitlistCourseId}/waitlist`
    );
    setWaitlist(res.data?.waitlist || []);
  };

  const promoteWaitlist = async (studentId?: string) => {
    setError('');
    try {
      const res = await registrarPost<{ data: { remainingWaitlist?: number } }>(
        `/api/registrar/courses/${waitlistCourseId}/waitlist/promote`,
        studentId ? { studentId } : {}
      );
      setMessage(`Promoted. Remaining on waitlist: ${res.data?.remainingWaitlist ?? 0}`);
      await loadWaitlist();
      if (termId) await loadEnrollments(termId);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Promote failed'
      );
    }
  };

  const stageSis = async () => {
    const lines = sisCsv.trim().split(/\r?\n/).filter(Boolean);
    const rows = lines.map((line) => {
      const [studentEmail, courseCode, externalStudentId, externalCourseId] = line.split(',').map((x) => x.trim());
      return {
        studentEmail,
        courseCode,
        externalStudentId: externalStudentId || studentEmail,
        externalCourseId: externalCourseId || courseCode,
      };
    });
    const res = await registrarPost<{ data: { batchId?: string; staged?: number } }>(
      '/api/registrar/sis/stage',
      { provider: 'csv', rows }
    );
    setMessage(`Staged batch ${res.data?.batchId} (${res.data?.staged} rows)`);
    await loadSis();
  };

  const applySis = async (batchId: string) => {
    const res = await axios.post(
      registrarUrl('/api/registrar/sis/apply'),
      { batchId },
      { headers: registrarAuthHeaders() }
    );
    setMessage(`Applied ${res.data?.data?.applied || 0}, rejected ${res.data?.data?.rejected || 0}`);
    await loadSis();
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'enrollments', label: 'History' },
    { id: 'bulk', label: 'Bulk / CSV' },
    { id: 'waitlist', label: 'Waitlist' },
    ...(canHolds ? [{ id: 'holds' as const, label: 'Holds' }] : []),
    ...(canSis ? [{ id: 'sis' as const, label: 'SIS import' }] : []),
  ];

  return (
    <div className={ru.page}>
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
        <div className={ru.alertError}>
          {error}
        </div>
      )}
      {message && (
        <div className={ru.alertOk}>
          {message}
        </div>
      )}

      {tab === 'summary' && (
        <section className="space-y-3">
          <h2 className="text-lg font-medium">Enrollment summary</h2>
          {loading && !summary ? (
            <p className={ru.muted}>Loading…</p>
          ) : (
            <div className="flex flex-wrap gap-4 text-sm">
              <div>
                Total: <span className="font-semibold">{summary?.total ?? 0}</span>
              </div>
              {(summary?.byStatus || []).map((row) => (
                <div key={row._id}>
                  {row._id}: <span className="font-medium">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'enrollments' && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-sm">
              Term
              <select
                className={ru.input}
                value={termId}
                onChange={(e) => setTermId(e.target.value)}
              >
                {terms.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name || t.code}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Status
              <select
                className={ru.input}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                {['all', 'active', 'dropped', 'withdrawn', 'completed', 'invited', 'inactive'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`${ru.link} text-sm`}
              onClick={() => termId && void loadEnrollments(termId)}
            >
              Refresh
            </button>
          </div>

          <form
            onSubmit={doTransfer}
            className={`${ru.card} grid gap-2 sm:grid-cols-3 text-sm`}
          >
            <h3 className="sm:col-span-3 font-medium">Transfer enrollment</h3>
            <EnrollmentChoice id={transferEnrollmentId} rows={enrollments} onClear={() => setTransferEnrollmentId('')} />
            <CoursePicker
              label="Move to course"
              picked={transferTo}
              required
              onPick={(c) => {
                setTransferTo(c);
                setTransferToCourseId(c?._id || '');
              }}
            />
            <input
              className={ru.input}
              placeholder="Reason"
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              required
            />
            <button type="submit" className={`sm:col-span-3 ${ru.btnPrimary}`}>
              Transfer
            </button>
          </form>

          <form
            onSubmit={doPatch}
            className={`${ru.card} grid gap-2 sm:grid-cols-3 text-sm`}
          >
            <h3 className="sm:col-span-3 font-medium">Update enrollment status</h3>
            <EnrollmentChoice id={patchId} rows={enrollments} onClear={() => setPatchId('')} />
            <select
              className={ru.input}
              value={patchStatus}
              onChange={(e) => setPatchStatus(e.target.value)}
            >
              {['active', 'dropped', 'withdrawn', 'completed', 'inactive'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              className={ru.input}
              placeholder="Audit reason (required)"
              value={patchReason}
              onChange={(e) => setPatchReason(e.target.value)}
              required
            />
            <button type="submit" className="sm:col-span-3 rounded border px-3 py-1.5">
              Save status
            </button>
          </form>

          <ul className={ru.list}>
            {enrollments.map((row) => (
              <li key={row._id} className="px-3 py-2 space-y-1">
                <div className="flex justify-between gap-2">
                  <span>
                    {row.studentId?.firstName} {row.studentId?.lastName} ·{' '}
                    {row.lmsCourseId?.catalog?.courseCode || ''} {row.lmsCourseId?.title || 'Course'}
                  </span>
                  <span className="text-gray-500">{words(row.status)}</span>
                </div>
                <div className="text-xs text-gray-500">
                  <button type="button" className={ru.link} onClick={() => setTransferEnrollmentId(row._id)}>
                    Transfer…
                  </button>
                  <button type="button" className={`ml-3 ${ru.link}`} onClick={() => setPatchId(row._id)}>
                    Change status…
                  </button>
                </div>
                {(row.statusHistory || []).slice(-2).length > 0 && (
                  <div className="text-xs text-gray-500">
                    Last: {(row.statusHistory || []).slice(-1)[0]?.reason || row.status}
                  </div>
                )}
              </li>
            ))}
            {!enrollments.length && (
              <li className={ru.empty}>No enrollments for this term/filter.</li>
            )}
          </ul>
        </section>
      )}

      {tab === 'bulk' && (
        <section className="space-y-4 text-sm">
          <p className="text-gray-600 dark:text-gray-400">
            Pick a course and students by name, or paste many lines of <code>student email,course code</code>. Preview checks the enrolment rules first.
          </p>
          <form onSubmit={bulkEnroll} className={`${ru.card} grid gap-2`}>
            <CoursePicker
              label="Course"
              picked={bulkCourse}
              onPick={(c) => {
                setBulkCourse(c);
                setBulkCourseId(c?._id || '');
              }}
            />
            <StudentAccountChips
              label="Students to enrol"
              picked={bulkStudents}
              onChange={(next) => {
                setBulkStudents(next);
                setBulkStudentIds(next.map((x) => x._id).join(','));
              }}
            />
            <span className="text-xs text-gray-500">Or paste many at once, one per line: student email, course code.</span>
            <textarea
              className={`${ru.textarea} min-h-[100px]`}
              placeholder={'asha@school.in,MATH9A\nravi@school.in,SCI9A'}
              value={bulkCsv}
              onChange={(e) => setBulkCsv(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
              Override soft rule violations (capacity, holds, window, prereqs)
            </label>
            {override && (
              <input
                className={ru.input}
                placeholder="Override reason (required)"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                required
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void runPreview()} className={ru.btnSecondary}>
                Preview rules
              </button>
              <button type="submit" className={ru.btnPrimary}>
                Apply bulk enroll
              </button>
            </div>
          </form>

          {preview && (
            <ul className={ru.list}>
              {preview.map((row, i) => (
                <li key={i} className="px-3 py-2">
                  <div className="font-medium">
                    {row.student?.email || row.studentId || row.studentRef} →{' '}
                    {row.courseId || row.courseRef}{' '}
                    <span className={row.allowed ? 'text-emerald-600' : 'text-red-600'}>
                      {row.allowed ? 'allowed' : 'blocked'}
                    </span>
                  </div>
                  {(row.violations || []).map((v) => (
                    <div key={v.code} className="text-xs text-red-700">
                      {v.message}
                      {v.overrideable ? ' (overrideable)' : ''}
                    </div>
                  ))}
                  {(row.warnings || []).map((w) => (
                    <div key={w.code} className="text-xs text-amber-700">
                      Warning: {w.message}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'waitlist' && (
        <section className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-2 items-end">
            <CoursePicker
              className="flex-1 min-w-[200px]"
              label="Course"
              picked={waitlistCourse}
              onPick={(c) => {
                setWaitlistCourse(c);
                setWaitlistCourseId(c?._id || '');
              }}
            />
            <button type="button" className={ru.btnSecondary} onClick={() => void loadWaitlist()}>
              Load waitlist
            </button>
            <button
              type="button"
              className={ru.btnPrimary}
              onClick={() => void promoteWaitlist()}
            >
              Promote first
            </button>
          </div>
          <ul className={ru.list}>
            {waitlist.map((w, i) => (
              <li key={i} className="px-3 py-2 flex justify-between gap-2">
                <span>
                  #{w.position ?? i + 1} {w.student?.firstName} {w.student?.lastName} · {w.student?.email}
                </span>
                <button
                  type="button"
                  className={ru.link}
                  onClick={() => void promoteWaitlist(w.student?._id)}
                >
                  Promote
                </button>
              </li>
            ))}
            {!waitlist.length && <li className={ru.empty}>No waitlist loaded.</li>}
          </ul>
        </section>
      )}

      {tab === 'holds' && canHolds && (
        <section className="space-y-4">
          <form
            onSubmit={placeHold}
            className={`${ru.card} grid gap-2 sm:grid-cols-2 text-sm`}
          >
            <StudentAccountPicker
              label="Student"
              picked={holdStudent}
              required
              onPick={(st) => {
                setHoldStudent(st);
                setHoldForm((f) => ({ ...f, studentId: st?._id || '' }));
              }}
            />
            <select
              className={`${ru.field} w-full`}
              value={holdForm.holdType}
              onChange={(e) => setHoldForm((f) => ({ ...f, holdType: e.target.value }))}
            >
              <option value="registration">registration</option>
              <option value="transcript">transcript</option>
              <option value="financial">financial</option>
              <option value="disciplinary">disciplinary</option>
              <option value="other">other</option>
            </select>
            <input
              className={`${ru.field} w-full sm:col-span-2`}
              placeholder="Reason"
              value={holdForm.reason}
              onChange={(e) => setHoldForm((f) => ({ ...f, reason: e.target.value }))}
              required
            />
            <label className="flex items-center gap-2 text-xs sm:col-span-2">
              <input
                type="checkbox"
                checked={holdForm.blocksTranscript}
                onChange={(e) => setHoldForm((f) => ({ ...f, blocksTranscript: e.target.checked }))}
              />
              Blocks transcript
            </label>
            <button type="submit" className={`sm:col-span-2 ${ru.btnPrimary}`}>
              Place hold
            </button>
          </form>

          <ul className={ru.list}>
            {holds.map((h) => (
              <li key={h._id} className="flex items-start justify-between gap-3 px-3 py-3 text-sm">
                <div>
                  <div className="font-medium">
                    {h.studentId?.firstName} {h.studentId?.lastName}{' '}
                    <span className="font-normal text-gray-500">({words(h.holdType)})</span>
                  </div>
                  <div className="text-gray-600 dark:text-gray-400 mt-0.5">{h.reason}</div>
                </div>
                <button type="button" onClick={() => void releaseHold(h._id)} className={ru.link}>
                  Release
                </button>
              </li>
            ))}
            {!holds.length && <li className="px-3 py-4 text-sm text-gray-500">No active holds.</li>}
          </ul>
        </section>
      )}

      {tab === 'sis' && canSis && (
        <section className="space-y-4 text-sm">
          <p className="text-gray-600 dark:text-gray-400">
            Full SIS import / staging inbox / grade export / live connectors:{' '}
            <a className={ru.link} href="/registrar/sis">
              Registrar → SIS
            </a>
            . Quick enrollment CSV still works below.
          </p>

          <div className={`${ru.cardMuted} space-y-2`}>
            <h3 className="font-medium">SIS runbook</h3>
            <ol className="list-decimal pl-5 space-y-1 text-gray-600 dark:text-gray-400">
              <li>Prefer CSV fallback when the partner API is down — stage → inbox → apply.</li>
              <li>
                Conflicts require an explicit override reason (min 8 chars) in the SIS inbox; do not
                auto-approve.
              </li>
              <li>
                Failed apply rows: set batch ID → Retry failed on SIS, or re-pull via Config → Run sync
                now.
              </li>
              <li>
                Schedule: set hourly/nightly in Settings or SIS Config, then cron{' '}
                <code>npm run worker:sis-sync -- --apply</code>.
              </li>
              <li>Live POST: set connector URL + env <code>*_SIS_DRY_RUN=false</code> for that provider.</li>
            </ol>
          </div>

          <p className="text-gray-600 dark:text-gray-400">
            CSV lines: <code>studentEmail,courseCode[,externalStudentId,externalCourseId]</code>
          </p>
          <textarea
            className={`${ru.textarea} font-mono`}
            value={sisCsv}
            onChange={(e) => setSisCsv(e.target.value)}
            placeholder="student@school.edu,CS101"
          />
          <button type="button" onClick={() => void stageSis()} className={ru.btnPrimary}>
            Stage import
          </button>

          <ul className={ru.list}>
            {sisRows.map((row) => (
              <li key={row._id} className="px-3 py-2 flex flex-wrap justify-between gap-2">
                <span>
                  {row.studentEmail || '—'} → {row.courseCode || '—'} · {words(row.status)}
                  {row.applyError ? ` (${row.applyError})` : ''}
                </span>
                {row.status === 'pending' && (
                  <button type="button" className={ru.link} onClick={() => void applySis(row.batchId)}>
                    Apply batch
                  </button>
                )}
              </li>
            ))}
            {!sisRows.length && <li className={ru.empty}>No staged rows.</li>}
          </ul>
        </section>
      )}
    </div>
  );
}

export default RegistrarOperations;
