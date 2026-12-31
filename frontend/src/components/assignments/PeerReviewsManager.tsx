import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, CheckCircle2, Search, UserPlus, Users } from 'lucide-react';
import { getMemoryAuthToken } from '../../utils/authToken';
import {
  autoAssignPeerReviews,
  createPeerReview,
  deletePeerReview,
  displayName,
  fetchPeerReviews,
  type PeerReviewAllocation,
} from '../../services/peerReviewApi';
import { words } from '../../utils/plainText';

const API_URL = import.meta.env.VITE_API_URL || '';

type StudentRow = {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
};

type SubmittedPoolRow = {
  _id: string;
  student:
    | string
    | {
        _id: string;
        firstName?: string;
        lastName?: string;
        email?: string;
      };
};

function studentIdOf(student: SubmittedPoolRow['student'] | StudentRow | string): string {
  if (!student) return '';
  if (typeof student === 'string') return student;
  return String(student._id);
}

function personLabel(person: { firstName?: string; lastName?: string; email?: string; _id?: string } | string | undefined): string {
  if (!person) return 'Unknown student';
  if (typeof person === 'string') return 'Unknown student';
  const name = `${person.firstName || ''} ${person.lastName || ''}`.trim();
  if (name) return name;
  if (person.email) return person.email;
  return 'Unknown student';
}

function initials(person: { firstName?: string; lastName?: string } | undefined): string {
  if (!person) return '?';
  const a = (person.firstName || '').trim().charAt(0);
  const b = (person.lastName || '').trim().charAt(0);
  return (a + b).toUpperCase() || '?';
}

const PeerReviewsManager: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('Peer Reviews');
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [completionRule, setCompletionRule] = useState('');
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [allocations, setAllocations] = useState<PeerReviewAllocation[]>([]);
  const [submittedPool, setSubmittedPool] = useState<SubmittedPoolRow[]>([]);
  const [submitters, setSubmitters] = useState<StudentRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [search, setSearch] = useState('');
  const [pickByAssessor, setPickByAssessor] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPeerReviews(id);
      setAllocations(data.allocations || []);
      setSubmittedPool(data.submittedPool || []);
      setSubmitters(
        (data.submitters || []).map((s: StudentRow) => ({
          _id: String(s._id),
          firstName: s.firstName || '',
          lastName: s.lastName || '',
          email: s.email || '',
        }))
      );
      setConfig(data.config || {});
      setCompletionRule(data.completionRule || '');
      const asn = await axios.get(`${API_URL}/api/assignments/${id}`, {
        headers: { Authorization: `Bearer ${getMemoryAuthToken()}` },
      });
      const asnData = asn.data?.data || asn.data;
      const asnTitle = asnData?.title || 'Assignment';
      setAssignmentTitle(asnTitle);
      setTitle(`${asnTitle} · Peer Reviews`);

      const moduleId = asnData?.module?._id || asnData?.module;
      let courseStudents: StudentRow[] = [];
      if (moduleId) {
        try {
          const mod = await axios.get(`${API_URL}/api/modules/${moduleId}`, {
            headers: { Authorization: `Bearer ${getMemoryAuthToken()}` },
          });
          const modData = mod.data?.data || mod.data;
          const courseId = modData?.course?._id || modData?.course;
          if (courseId) {
            const course = await axios.get(`${API_URL}/api/courses/${courseId}`, {
              headers: { Authorization: `Bearer ${getMemoryAuthToken()}` },
            });
            const courseData = course.data?.data || course.data;
            const raw = courseData?.students || [];
            courseStudents = (Array.isArray(raw) ? raw : [])
              .map((s: StudentRow | string) =>
                typeof s === 'string'
                  ? null
                  : {
                      _id: String(s._id),
                      firstName: s.firstName,
                      lastName: s.lastName,
                      email: s.email,
                    }
              )
              .filter(Boolean) as StudentRow[];
          }
        } catch {
          /* fall through — submitters from peer-review API are enough */
        }
      }
      setStudents(courseStudents);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to load peer reviews');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const nameById = useMemo(() => {
    const map = new Map<string, StudentRow>();
    // Prefer server-hydrated submitters (names already resolved from User collection)
    for (const s of submitters) {
      if (s?._id) map.set(String(s._id), s);
    }
    for (const s of students) {
      if (!s?._id) continue;
      const key = String(s._id);
      if (!map.has(key) || !map.get(key)?.firstName) map.set(key, s);
    }
    for (const row of submittedPool) {
      const student = row.student;
      if (student && typeof student === 'object' && student._id) {
        const key = String(student._id);
        if (!map.has(key) || !map.get(key)?.firstName) {
          map.set(key, {
            _id: key,
            firstName: student.firstName,
            lastName: student.lastName,
            email: student.email,
          });
        }
      }
    }
    for (const a of allocations) {
      for (const person of [a.assessor, a.user]) {
        if (person && typeof person === 'object' && person._id) {
          const key = String(person._id);
          if (!map.has(key) || !map.get(key)?.firstName) {
            map.set(key, {
              _id: key,
              firstName: person.firstName,
              lastName: person.lastName,
              email: person.email,
            });
          }
        }
      }
    }
    return map;
  }, [submitters, students, submittedPool, allocations]);

  const allocationsByAssessor = useMemo(() => {
    const map = new Map<string, PeerReviewAllocation[]>();
    for (const a of allocations) {
      const key = typeof a.assessor === 'string' ? a.assessor : String(a.assessor?._id);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return map;
  }, [allocations]);

  const rows = useMemo(() => {
    // Prefer canonical submitters from API when present
    if (submitters.length) {
      return [...submitters].sort((a, b) => personLabel(a).localeCompare(personLabel(b)));
    }
    const ids = new Set<string>();
    for (const row of submittedPool) ids.add(studentIdOf(row.student));
    return [...ids]
      .filter(Boolean)
      .map((sid) => nameById.get(sid) || { _id: sid, firstName: 'Unknown', lastName: 'student' })
      .sort((a, b) => personLabel(a).localeCompare(personLabel(b)));
  }, [submitters, submittedPool, nameById]);

  const filtered = rows.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return personLabel(s).toLowerCase().includes(q) || (s.email || '').toLowerCase().includes(q);
  });

  const completedCount = allocations.filter((a) => a.workflowState === 'completed').length;

  const onAdd = async (assessorId: string) => {
    if (!id) return;
    const userId = pickByAssessor[assessorId];
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      await createPeerReview(id, { assessorId, userId });
      setPickByAssessor((prev) => ({ ...prev, [assessorId]: '' }));
      await refresh();
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to add peer review');
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (prid: string) => {
    if (!id) return;
    setBusy(true);
    try {
      await deletePeerReview(id, prid);
      await refresh();
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to remove');
    } finally {
      setBusy(false);
    }
  };

  const onAuto = async () => {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await autoAssignPeerReviews(id, true);
      await refresh();
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Auto-assign failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
        <p className="p-8 text-sm text-slate-600 dark:text-slate-300">Loading peer reviews…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950" data-testid="peer-reviews-manager">
      <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-4 px-4 py-5 md:px-6">
          <div className="min-w-0">
            <button
              type="button"
              className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              onClick={() => navigate(`/assignments/${id}/view`)}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to assignment
            </button>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Peer Reviews
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{assignmentTitle || title}</p>
            <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{completionRule}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Users className="h-3.5 w-3.5" />
              {rows.length} submitted
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {allocations.length} assigned
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {completedCount} completed
            </span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-6 md:px-6">
        {error && (
          <p
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search students by name or email"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 shadow-sm outline-none ring-slate-300 placeholder:text-slate-400 focus:ring-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                aria-label="Search students"
              />
            </div>

            <ul className="space-y-3">
              {filtered.map((student) => {
                const sid = String(student._id);
                const assigned = allocationsByAssessor.get(sid) || [];
                const candidates = rows.filter((c) => String(c._id) !== sid);
                const label = personLabel(student);
                return (
                  <li
                    key={sid}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
                    data-assessor-id={sid}
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {initials(student)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{label}</div>
                        {student.email && (
                          <div className="truncate text-xs text-slate-500 dark:text-slate-400">{student.email}</div>
                        )}

                        {assigned.length === 0 ? (
                          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                            None assigned yet
                          </p>
                        ) : (
                          <ul className="mt-3 space-y-2">
                            {assigned.map((a) => (
                              <li
                                key={a._id}
                                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-800/50"
                              >
                                <span className="min-w-0 text-slate-700 dark:text-slate-200">
                                  Reviews <strong>{displayName(a.user)}</strong>
                                  <span
                                    className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                      a.workflowState === 'completed'
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                                    }`}
                                  >
                                    {words(a.workflowState)}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-3">
                                  <Link
                                    to={`/assignments/${id}/peer-reviews/${a._id}`}
                                    className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                                  >
                                    View
                                  </Link>
                                  <button
                                    type="button"
                                    className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
                                    disabled={busy}
                                    onClick={() => void onRemove(a._id)}
                                  >
                                    Remove
                                  </button>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <span className="text-sm text-slate-600 dark:text-slate-300">
                            Give {label} another submission to assess
                          </span>
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <select
                              className="min-w-[12rem] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-950"
                              value={pickByAssessor[sid] || ''}
                              onChange={(e) =>
                                setPickByAssessor((prev) => ({ ...prev, [sid]: e.target.value }))
                              }
                              aria-label={`Select student for ${label}`}
                            >
                              <option value="">Select student…</option>
                              {candidates.map((c) => (
                                <option key={c._id} value={c._id}>
                                  {personLabel(c)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                              disabled={busy || !pickByAssessor[sid]}
                              onClick={() => void onAdd(sid)}
                            >
                              <UserPlus className="h-4 w-4" />
                              Add
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
              {!filtered.length && (
                <li className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                  No submitted students yet. Students must submit before you can assign peer reviews.
                </li>
              )}
            </ul>
          </div>

          <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 lg:sticky lg:top-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Automatically assign reviews
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Assign reviews to students who have submitted but still need peer-review assignments
              {config.automaticPeerReviews ? ' (auto-assign is enabled on this assignment).' : '.'}
            </p>
            <button
              type="button"
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
              disabled={busy}
              onClick={() => void onAuto()}
            >
              <Users className="h-4 w-4" />
              Run auto-assign now
            </button>
            <Link
              to={`/assignments/${id}/edit`}
              className="mt-3 block text-center text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              Edit assignment settings
            </Link>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default PeerReviewsManager;
