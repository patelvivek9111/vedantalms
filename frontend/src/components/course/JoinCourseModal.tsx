import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getMemoryAuthToken } from '../../utils/authToken';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import { CheckCircle2, Clock, Info, ListOrdered, Loader2, X, XCircle } from 'lucide-react';
import { API_URL } from '../../config';
import { useCourse } from '../../contexts/CourseContext';
import { parseJoinCredential } from '../../utils/joinCourseToken';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';

type JoinPhase =
  | 'idle'
  | 'loading'
  | 'done_enrolled'
  | 'done_awaiting'
  | 'done_waitlist'
  | 'info_join_state'
  | 'error';

const QR_DUPLICATE_STATES = ['already_pending', 'already_waitlist', 'already_enrolled'] as const;
type QrDuplicateState = (typeof QR_DUPLICATE_STATES)[number];

function headlineForJoinState(state: string): string {
  switch (state) {
    case 'already_pending':
      return 'Already waiting for approval';
    case 'already_waitlist':
      return 'Already on the waitlist';
    case 'already_enrolled':
      return 'Already in this course';
    default:
      return 'Here is your status';
  }
}

interface JoinCourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCredential?: string;
}

const JoinCourseModal: React.FC<JoinCourseModalProps> = ({ isOpen, onClose, initialCredential }) => {
  const navigate = useNavigate();
  const { getCourses } = useCourse();
  const [manualCode, setManualCode] = useState('');
  const [phase, setPhase] = useState<JoinPhase>('idle');
  const [message, setMessage] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [waitlistPosition, setWaitlistPosition] = useState<number | null>(null);
  const [joinStateKind, setJoinStateKind] = useState<QrDuplicateState | ''>('');
  const urlAttemptRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setManualCode('');
    setPhase('idle');
    setMessage('');
    setCourseTitle('');
    setWaitlistPosition(null);
    setJoinStateKind('');
    urlAttemptRef.current = false;
  }, []);

  const enrollWithCredential = useCallback(
    async (raw: string) => {
      const cred = parseJoinCredential(raw);
      if (!cred?.token && !cred?.joinCode) {
        setPhase('error');
        setJoinStateKind('');
        setMessage(
          'That does not look like a valid join code. Enter the 8 characters from your instructor, or paste the full page address if you opened it from a QR scan.'
        );
        return;
      }
      setPhase('loading');
      setMessage('');
      setCourseTitle('');
      setWaitlistPosition(null);
      setJoinStateKind('');
      try {
        const auth = getMemoryAuthToken();
        const body = cred.joinCode ? { joinCode: cred.joinCode } : { token: cred.token };
        const res = await axios.post(`${API_URL}/api/courses/enroll-by-qr`, body, {
          headers: { Authorization: `Bearer ${auth}` },
        });
        const d = res.data || {};
        await getCourses().catch(() => {});

        if (d.awaitingTeacherApproval) {
          setPhase('done_awaiting');
          setCourseTitle(typeof d.courseTitle === 'string' ? d.courseTitle : 'This course');
          setMessage(typeof d.message === 'string' ? d.message : '');
          return;
        }

        if (d.waitlisted) {
          setPhase('done_waitlist');
          setCourseTitle(typeof d.courseTitle === 'string' ? d.courseTitle : 'This course');
          setWaitlistPosition(typeof d.position === 'number' ? d.position : null);
          setMessage(typeof d.message === 'string' ? d.message : '');
          return;
        }

        const cid = d.courseId as string | undefined;
        const okMsg = d.message || 'Successfully enrolled in the course!';
        setPhase('done_enrolled');
        setMessage(okMsg);
        toast.success(okMsg);
        setTimeout(() => {
          if (cid) navigate(`/courses/${cid}`, { replace: true });
          else navigate('/dashboard', { replace: true });
        }, 1600);
      } catch (e: any) {
        const data = e.response?.data;
        const msg = data?.message || e.message || 'Could not join this course';
        const joinState = data?.joinState as string | undefined;
        if (joinState && (QR_DUPLICATE_STATES as readonly string[]).includes(joinState)) {
          setPhase('info_join_state');
          setJoinStateKind(joinState as QrDuplicateState);
          setMessage(typeof data?.message === 'string' ? data.message : msg);
          return;
        }
        setPhase('error');
        urlAttemptRef.current = false;
        setMessage(msg);
        toast.error(msg);
      }
    },
    [getCourses, navigate]
  );

  useEffect(() => {
    if (!isOpen) {
      reset();
      return;
    }
    const raw = initialCredential?.trim();
    if (raw && !urlAttemptRef.current) {
      urlAttemptRef.current = true;
      void enrollWithCredential(raw);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialCredential, enrollWithCredential, reset]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const terminal =
    phase === 'done_awaiting' ||
    phase === 'done_waitlist' ||
    phase === 'done_enrolled' ||
    phase === 'info_join_state';
  const showManualForm = !terminal && !(phase === 'loading' && Boolean(initialCredential?.trim()));

  const onSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    void enrollWithCredential(manualCode);
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-course-title"
        className="ms-theme ms-app flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-lg border border-ms-line bg-ms-page text-ms-ink sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-ms-line px-5 py-4">
          <div>
            <h2 id="join-course-title" className="ms-display text-[26px]">
              Join a course
            </h2>
            <p className="mt-1 text-[15px] leading-snug text-ms-muted">
              Enter the 8-character join code from your instructor. If seats are open, they approve the request. If the course is full, you join the waitlist.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ms-muted hover:bg-ms-sunk hover:text-ms-ink"
            aria-label="Close join course"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {phase === 'loading' && (
            <div className="flex items-center gap-2.5 text-[16px] text-ms-ink">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-ms-accent" aria-hidden />
              Joining course…
            </div>
          )}

          {phase === 'done_enrolled' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
                <div>
                  <div className="text-[16px] font-semibold text-emerald-900 dark:text-emerald-100">You&apos;re enrolled</div>
                  <p className="mt-1 text-[15px] text-emerald-800 dark:text-emerald-200">{message}</p>
                  <p className="mt-1 text-[15px] text-emerald-700 dark:text-emerald-300">Opening the course…</p>
                </div>
              </div>
            </div>
          )}

          {phase === 'done_awaiting' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-ms-accent" aria-hidden />
                <div>
                  <div className="text-[16px] font-semibold">Request received</div>
                  <p className="mt-1 text-[16px]">{courseTitle}</p>
                  <p className="mt-1 text-[15px] text-ms-muted">
                    {message || 'Please wait for your instructor to approve your enrollment. You are not enrolled yet.'}
                  </p>
                </div>
              </div>
              <button type="button" onClick={onClose} className={`${ms.btnPrimary} w-full`}>
                Close
              </button>
            </div>
          )}

          {phase === 'done_waitlist' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5">
                <ListOrdered className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
                <div>
                  <div className="text-[16px] font-semibold">On the waitlist</div>
                  <p className="mt-1 text-[16px]">{courseTitle}</p>
                  {waitlistPosition != null && (
                    <p className="mt-1 text-[15px] text-ms-muted">Position {waitlistPosition}</p>
                  )}
                  <p className="mt-1 text-[15px] text-ms-muted">
                    {message || 'The course is full. Please wait while your instructor manages the waitlist.'}
                  </p>
                </div>
              </div>
              <button type="button" onClick={onClose} className={`${ms.btnPrimary} w-full`}>
                Close
              </button>
            </div>
          )}

          {phase === 'info_join_state' && joinStateKind && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-ms-muted" aria-hidden />
                <div>
                  <div className="text-[16px] font-semibold">{headlineForJoinState(joinStateKind)}</div>
                  <p className="mt-1 text-[15px] text-ms-muted">{message}</p>
                </div>
              </div>
              <button type="button" onClick={onClose} className={`${ms.btnSecondary} w-full`}>
                Close
              </button>
            </div>
          )}

          {phase === 'error' && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900/50 dark:bg-red-950/30">
              <div className="flex items-start gap-2.5">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden />
                <div>
                  <div className="text-[16px] font-semibold text-red-900 dark:text-red-100">Could not join</div>
                  <p className="mt-1 text-[15px] text-red-800 dark:text-red-200">{message}</p>
                </div>
              </div>
            </div>
          )}

          {showManualForm && (
            <form onSubmit={onSubmitManual} className="space-y-3">
              <div>
                <label htmlFor="join-course-credential" className={ms.label}>
                  Join code
                </label>
                <input
                  ref={inputRef}
                  id="join-course-credential"
                  type="text"
                  name="joinCode"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  className={`${ms.input} font-mono`}
                  placeholder="e.g. F4KH9P2N"
                />
              </div>
              <button
                type="submit"
                disabled={phase === 'loading' || !manualCode.trim()}
                className={`${ms.btnPrimary} w-full`}
              >
                {phase === 'loading' ? 'Joining…' : 'Join course'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default JoinCourseModal;
