import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import api from '../../services/api';
import BaseModal from '../common/BaseModal';
import FileAttachmentPanel from '../files/FileAttachmentPanel';
import PersonAvatar from './PersonAvatar';
import { fileAssetIdsFromFiles, type NormalizedFile } from '../../utils/fileTypes';
import { ms } from '../../styles/ms';

type Group = 'teachers' | 'students' | 'admins';

export type ComposeSeed = { subject: string; body: string; courseId?: string };

type ComposeModalProps = {
  open: boolean;
  user: { _id: string; role?: string } | null;
  courses: { _id: string; title: string }[];
  /** Fills in a forwarded message. A new object starts a new draft. */
  seed: ComposeSeed | null;
  onClose: () => void;
  onSent: () => void;
};

const nameOf = (person: any) => `${person.firstName || ''} ${person.lastName || ''}`.trim() || person.email || 'Unknown';

async function loadGroup(group: Group, role: string | undefined, courseId: string): Promise<any[]> {
  if (group === 'admins') return (await api.get('/users/search?role=admin')).data.data || [];
  if (role === 'admin') {
    const roles = group === 'teachers' ? 'teacher,admin' : 'student';
    return (await api.get(`/users/search?role=${roles}`)).data.data || [];
  }
  if (group === 'students') {
    const { data } = await api.get(`/courses/${courseId}/students`);
    return Array.isArray(data) ? data : [];
  }
  if (role === 'teacher') return (await api.get('/users/search?role=teacher,admin')).data.data || [];
  const instructor = (await api.get(`/courses/${courseId}`)).data.data?.instructor;
  return instructor ? [instructor] : [];
}

/** Stays mounted while closed, so an unfinished message is still there when the dialog is opened again. */
const ComposeModal: React.FC<ComposeModalProps> = ({ open, user, courses, seed, onClose, onSent }) => {
  const isAdmin = user?.role === 'admin';

  const [courseId, setCourseId] = useState('');
  const [recipients, setRecipients] = useState<any[]>([]);
  const [wholeClass, setWholeClass] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[] | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [groupPeople, setGroupPeople] = useState<any[] | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState<NormalizedFile[]>([]);
  const [separately, setSeparately] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);

  const course = courseId || courses[0]?._id || '';
  const searching = query.trim().length >= 2;
  const listOpen = searching || group !== null;

  const closeList = () => {
    setQuery('');
    setGroup(null);
  };
  const closeListAndRefocus = () => {
    closeList();
    toInputRef.current?.focus();
  };

  useEffect(() => {
    if (!listOpen) return undefined;
    const onMouseDown = (event: MouseEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) closeList();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [listOpen]);

  const reset = (next?: ComposeSeed | null) => {
    setCourseId(next?.courseId ?? '');
    setRecipients([]);
    setWholeClass(false);
    setQuery('');
    setGroup(null);
    setSubject(next?.subject ?? '');
    setBody(next?.body ?? '');
    setAttachments([]);
    setSeparately(false);
    setError(null);
  };

  useEffect(() => {
    if (seed) reset(seed);
  }, [seed]);

  useEffect(() => {
    setResults(null);
    const text = query.trim();
    if (text.length < 2) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      const encoded = encodeURIComponent(text);
      api
        .get(`/users/search?name=${encoded}&email=${encoded}`)
        .then((res) => current && setResults(res.data.data || []))
        .catch(() => current && setResults([]));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    setGroupPeople(null);
    if (!group) return undefined;
    let current = true;
    loadGroup(group, user?.role, course)
      .then((people) => current && setGroupPeople(people))
      .catch(() => current && setGroupPeople([]));
    return () => {
      current = false;
    };
  }, [group, course, user?.role]);

  const isAdded = (person: any) => recipients.some((other) => other._id === person._id);
  const notMe = (person: any) => person._id !== user?._id;

  const addPeople = (people: any[]) => {
    setWholeClass(false);
    setRecipients([...recipients, ...people.filter((person) => notMe(person) && !isAdded(person))]);
  };
  const togglePerson = (person: any) =>
    isAdded(person) ? setRecipients(recipients.filter((other) => other._id !== person._id)) : addPeople([person]);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!wholeClass && recipients.length === 0) return setError('Add at least one person.');
    if (!subject.trim()) return setError('Add a subject.');
    if (!body.trim()) return setError('Write a message.');

    setError(null);
    setSending(true);
    try {
      const people = wholeClass ? await loadGroup('students', user?.role, course) : recipients;
      const participantIds = people.filter(notMe).map((person) => person._id);
      if (participantIds.length === 0) {
        setError('This course has no students yet.');
        return;
      }
      await api.post('/inbox/conversations', {
        course: isAdmin ? null : course,
        participantIds,
        subject,
        body,
        sendIndividually: separately && participantIds.length > 1,
        fileAssetIds: fileAssetIdsFromFiles(attachments),
      });
      reset();
      onSent();
    } catch (err: any) {
      setError(
        err.response?.data?.error || err.response?.data?.message || "Your message wasn't sent. Try again."
      );
    } finally {
      setSending(false);
    }
  };

  const groups: { value: Group; label: string }[] = [
    { value: 'teachers', label: 'Teachers' },
    { value: 'students', label: 'Students' },
    ...(isAdmin ? [{ value: 'admins' as const, label: 'Admins' }] : []),
  ];

  const people = (searching ? results : group ? groupPeople : null)?.filter(notMe);
  const courseTitle = courses.find((option) => option._id === course)?.title;
  const choice = (active: boolean) =>
    `rounded-md px-2.5 py-2 text-[15px] leading-none transition-colors ${
      active ? 'bg-ms-sunk font-semibold text-ms-ink' : 'text-ms-accent hover:bg-ms-sunk'
    }`;

  return (
    <BaseModal
      isOpen={open}
      onClose={onClose}
      title="New message"
      size="xl"
      ariaLabelledBy="compose-title"
      overlayClassName="ms-theme ms-app"
      className="!max-w-2xl !bg-ms-page"
      headerClassName="!border-ms-line"
      closeOnOverlayClick={false}
      closeOnEscape={!sending}
      enableSwipeToDismiss={false}
    >
      <form onSubmit={send} className="space-y-5" noValidate>
        {!isAdmin && courses.length > 0 && (
          <div>
            <label htmlFor="compose-course" className={ms.label}>
              Course
            </label>
            <select
              id="compose-course"
              className={ms.input}
              value={course}
              onChange={(event) => setCourseId(event.target.value)}
            >
              {courses.map((option) => (
                <option key={option._id} value={option._id}>
                  {option.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="compose-to" className={ms.label}>
            To
          </label>
          {(wholeClass || recipients.length > 0) && (
            <ul className="mt-1.5 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
              {(wholeClass ? [{ _id: 'class', firstName: `Everyone in ${courseTitle}` }] : recipients).map((person) => (
                <li
                  key={person._id}
                  className="flex max-w-full items-center rounded-md bg-ms-sunk pl-2.5 text-[15px] text-ms-ink"
                >
                  <span className="truncate">{nameOf(person)}</span>
                  <button
                    type="button"
                    onClick={() => (wholeClass ? setWholeClass(false) : togglePerson(person))}
                    aria-label={`Remove ${nameOf(person)}`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted hover:text-ms-ink"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div
            ref={pickerRef}
            className="relative"
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !listOpen) return;
              // Close only the list, not the whole dialog.
              event.stopPropagation();
              closeListAndRefocus();
            }}
          >
          <input
            ref={toInputRef}
            id="compose-to"
            type="text"
            autoComplete="off"
            className={ms.input}
            placeholder="Type a name or email"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setGroup(null);
            }}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-1" role="group" aria-label="Choose from a list">
            {groups.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-expanded={group === option.value}
                onClick={() => {
                  setQuery('');
                  setGroup(group === option.value ? null : option.value);
                }}
                className={choice(group === option.value)}
              >
                {option.label}
              </button>
            ))}
            {!isAdmin && course && (
              <button
                type="button"
                aria-pressed={wholeClass}
                onClick={() => {
                  setWholeClass(!wholeClass);
                  setRecipients([]);
                  setGroup(null);
                  setQuery('');
                }}
                className={choice(wholeClass)}
              >
                Whole class
              </button>
            )}
          </div>

          {listOpen && (
            <div className="absolute inset-x-0 top-full z-10 mt-1.5 overflow-hidden rounded-md border border-ms-line bg-ms-page shadow-lg">
              <div className="flex items-center justify-between border-b border-ms-line pl-3.5 pr-1.5">
                {group && people && people.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      addPeople(people);
                      closeListAndRefocus();
                    }}
                    className="py-3 text-left text-[15px] font-semibold text-ms-accent hover:underline"
                  >
                    Add all {people.length}
                  </button>
                ) : (
                  <span className="py-3 text-[15px] text-ms-muted">Choose a person</span>
                )}
                <button
                  type="button"
                  onClick={closeListAndRefocus}
                  aria-label="Close list"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted hover:bg-ms-sunk hover:text-ms-ink"
                >
                  <X className="h-[18px] w-[18px]" aria-hidden />
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto">
              {!people ? (
                <p role="status" className="px-3.5 py-3 text-[15px] text-ms-muted">
                  Loading…
                </p>
              ) : people.length === 0 ? (
                <p className="px-3.5 py-3 text-[15px] text-ms-muted">No one found</p>
              ) : (
                <ul className="divide-y divide-ms-line">
                  {people.map((person) => (
                    <li key={person._id}>
                      <button
                        type="button"
                        aria-pressed={isAdded(person)}
                        onClick={() => {
                          togglePerson(person);
                          closeListAndRefocus();
                        }}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-ms-sunk focus-visible:![outline-offset:-2px]"
                      >
                        <PersonAvatar person={person} className="h-9 w-9" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] leading-snug text-ms-ink">{nameOf(person)}</span>
                          <span className="block truncate text-[14px] leading-snug text-ms-muted">
                            {[person.email, person.role].filter(Boolean).join(', ')}
                          </span>
                        </span>
                        {isAdded(person) && <Check className="h-[18px] w-[18px] shrink-0 text-ms-accent" aria-hidden />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </div>
          )}
          </div>
        </div>

        <div>
          <label htmlFor="compose-subject" className={ms.label}>
            Subject
          </label>
          <input
            id="compose-subject"
            type="text"
            className={ms.input}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="compose-message" className={ms.label}>
            Message
          </label>
          <textarea
            id="compose-message"
            rows={7}
            className={`${ms.input} resize-y`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </div>

        <FileAttachmentPanel
          compact
          files={attachments}
          onChange={setAttachments}
          category="temporary"
          label="Attach files"
        />

        {(wholeClass || recipients.length > 1) && (
          <label className="flex cursor-pointer items-start gap-3 text-[16px] text-ms-ink">
            <input
              type="checkbox"
              checked={separately}
              onChange={(event) => setSeparately(event.target.checked)}
              className="mt-0.5 h-[18px] w-[18px] shrink-0"
              style={{ accentColor: 'rgb(var(--ms-accent))' }}
            />
            Send to each person separately, so they don't see each other's replies
          </label>
        )}

        {error && (
          <p role="alert" className="text-[16px] text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-ms-line pt-5">
          <button type="button" onClick={onClose} disabled={sending} className={ms.btnSecondary}>
            Close
          </button>
          <button type="submit" disabled={sending} className={ms.btnPrimary}>
            {sending ? 'Sending…' : 'Send message'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
};

export default ComposeModal;
