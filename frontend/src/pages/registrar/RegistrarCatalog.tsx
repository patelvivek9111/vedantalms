import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { registrarGet, registrarPatch, registrarPost } from './registrarApi';
import { errorMessage } from './sisPeopleApi';
import { ru } from './registrarUi';
import type { CatalogJoining, CatalogOptions } from '../../services/catalogOptions';

type Course = {
  _id: string;
  title: string;
  courseCode: string;
  subject: string;
  levels: string[];
  instructor: string;
  term: string;
  isPublic: boolean;
  hidden: string[];
  closed: string | null;
  joining: '' | CatalogJoining;
  joiningNow: CatalogJoining;
  studentCount: number;
  limit: number | null;
};

const JOINING: { id: CatalogJoining; label: string; hint: string }[] = [
  { id: 'direct', label: 'Students enroll themselves', hint: 'They get a place straight away if there is one and they meet the prerequisites.' },
  { id: 'approval', label: 'Students ask, and the teacher approves', hint: 'The request goes to the course teacher.' },
  { id: 'office', label: 'Only the office adds students', hint: 'Students can browse, but there is no button to join. A join code from the teacher still works.' },
];
const joiningLabel = (id: CatalogJoining) => JOINING.find((j) => j.id === id)!.label;

const HIDDEN: Record<string, string> = {
  setting_off: 'switched off for the catalog',
  not_published: 'not published',
  no_dates: 'no start or end date',
};
const CLOSED: Record<string, string> = {
  term_closed: 'its term is not open for enrollment',
  ended: 'the course has ended',
  deadline_passed: 'the enrollment deadline has passed',
};
const FILTERS = [
  ['all', 'All courses'],
  ['listed', 'Shown to students'],
  ['hidden', 'Hidden'],
] as const;

const places = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

function CourseEditor({
  course,
  options,
  onSave,
  onCancel,
}: {
  course: Course;
  options: CatalogOptions;
  onSave: (patch: Partial<Course>) => Promise<void>;
  onCancel: () => void;
}) {
  const [subject, setSubject] = useState(course.subject);
  const [levels, setLevels] = useState(course.levels);
  const [joining, setJoining] = useState(course.joining);
  const [saving, setSaving] = useState(false);
  const levelChoices = [...new Set([...options.levels, ...course.levels])];
  const id = `course-${course._id}`;

  return (
    <form
      className="mt-3 space-y-4 rounded-lg bg-ms-sunk p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        await onSave({ subject, levels, joining });
        setSaving(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={ru.label} htmlFor={`${id}-subject`}>
          Subject
          {options.subjects.length ? (
            <select id={`${id}-subject`} className={ru.select} value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">No subject</option>
              {[...new Set([...options.subjects, ...(course.subject ? [course.subject] : [])])].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          ) : (
            <input id={`${id}-subject`} className={ru.input} value={subject} onChange={(e) => setSubject(e.target.value)} />
          )}
        </label>
        <label className={ru.label} htmlFor={`${id}-joining`}>
          How students join
          <select id={`${id}-joining`} className={ru.select} value={joining} onChange={(e) => setJoining(e.target.value as Course['joining'])}>
            <option value="">Same as the catalog rule</option>
            {JOINING.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {levelChoices.length > 0 && (
        <fieldset>
          <legend className={ru.label}>{options.mode === 'college' ? 'Level' : 'Classes this course is for'}</legend>
          <p className={ru.muted}>Choose none if it is open to everyone.</p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {levelChoices.map((level) => (
              <label key={level} className="inline-flex min-h-[40px] items-center gap-2 text-[16px]">
                <input
                  type="checkbox"
                  checked={levels.includes(level)}
                  onChange={() => setLevels((l) => (l.includes(level) ? l.filter((x) => x !== level) : [...l, level]))}
                />
                {level}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ru.btnPrimary} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={ru.btnSecondary} onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Rules({
  options,
  courses,
  save,
  move,
}: {
  options: CatalogOptions;
  courses: Course[];
  save: (patch: Partial<CatalogOptions>, done: string) => Promise<void>;
  move: (from: string, to: string) => Promise<void>;
}) {
  const [adding, setAdding] = useState('');
  const unlisted = useMemo(() => {
    const known = new Set(options.subjects.map((s) => s.toLowerCase()));
    const counts = new Map<string, number>();
    for (const c of courses) {
      const name = c.subject.trim();
      if (name && !known.has(name.toLowerCase())) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [courses, options.subjects]);

  return (
    <div className="max-w-3xl space-y-8">
      <fieldset>
        <legend className={ru.sectionTitle}>How students join from the catalog</legend>
        <div className="space-y-3">
          {JOINING.map((j) => (
            <label key={j.id} className="flex cursor-pointer items-start gap-3">
              <input
                type="radio"
                name="catalog-joining"
                className="mt-1.5"
                checked={options.joining === j.id}
                onChange={() => void save({ joining: j.id }, 'Joining rule saved')}
              />
              <span>
                <span className="block text-[16px] font-medium text-ms-ink">{j.label}</span>
                <span className={ru.muted}>{j.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <p className={`${ru.muted} mt-3`}>
          You can choose differently for one course under <strong>Courses</strong>. A section set to approval or office only always keeps
          that.
        </p>
      </fieldset>

      {options.mode !== 'college' && (
        <section>
          <h3 className={ru.sectionTitle}>Classes</h3>
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              className="mt-1.5"
              checked={options.ownClassOnly}
              onChange={(e) => void save({ ownClassOnly: e.target.checked }, 'Class rule saved')}
            />
            <span>
              <span className="block text-[16px] font-medium text-ms-ink">Students see only courses for their own class</span>
              <span className={ru.muted}>
                A course with no class chosen is open to everyone. A student’s class comes from their student record.
              </span>
            </span>
          </label>
        </section>
      )}

      <section>
        <h3 className={ru.sectionTitle}>Subjects</h3>
        <p className={ru.muted}>
          {options.subjects.length
            ? 'Teachers choose from this list, so each subject has one spelling.'
            : 'The list is empty, so teachers type any subject. Add subjects to make them choose from a list.'}
        </p>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const names = adding.split(',').map((s) => s.trim()).filter(Boolean);
            if (!names.length) return;
            await save({ subjects: [...options.subjects, ...names] }, 'Subject list saved');
            setAdding('');
          }}
        >
          <input
            aria-label="Add subjects"
            placeholder="Mathematics, Science"
            className={`${ru.field} w-full sm:w-80`}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          />
          <button type="submit" className={ru.btnSecondary}>
            Add
          </button>
        </form>
        {options.subjects.length > 0 && (
          <ul className={`${ru.list} mt-3`}>
            {options.subjects.map((s) => (
              <li key={s} className={`${ru.listItem} flex items-center justify-between gap-3`}>
                {s}
                <button
                  type="button"
                  className={ru.btnGhost}
                  aria-label={`Remove ${s}`}
                  onClick={() => void save({ subjects: options.subjects.filter((x) => x !== s) }, `${s} removed from the list`)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {unlisted.length > 0 && (
          <div className="mt-6">
            <h4 className={ru.cardTitle}>Used on courses, but not on the list</h4>
            <ul className={`${ru.list} mt-3`}>
              {unlisted.map(([name, total]) => (
                <li key={name} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-3`}>
                  <span>
                    {name} <span className="text-ms-muted">({places(total, 'course')})</span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={ru.btnSecondary}
                      aria-label={`Add ${name} to the list`}
                      onClick={() => void save({ subjects: [...options.subjects, name] }, `${name} added to the list`)}
                    >
                      Add to list
                    </button>
                    {options.subjects.length > 0 && (
                      <select
                        aria-label={`Change ${name} to`}
                        className={ru.field}
                        value=""
                        onChange={(e) => e.target.value && void move(name, e.target.value)}
                      >
                        <option value="">Change to…</option>
                        {options.subjects.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

/** Office screen for the course catalog: what students can see, why the rest is hidden, and the rules. */
export function RegistrarCatalog() {
  const { user } = useAuth();
  // Branch-limited office staff see their own courses, not the institution's rules.
  const mayChangeRules =
    user?.role === 'admin' || (user?.role === 'registrar' && !(user as { branchAccountId?: string }).branchAccountId);
  const [tab, setTab] = useState<'courses' | 'rules'>('courses');
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [options, setOptions] = useState<CatalogOptions | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, opts] = await Promise.all([
        registrarGet<{ data: Course[] }>('/api/registrar/catalog/courses'),
        registrarGet<{ data: CatalogOptions }>('/api/catalog/options'),
      ]);
      setCourses(list.data);
      setOptions(opts.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the catalog'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<string>) => {
    setError('');
    setMessage('');
    try {
      setMessage(await work());
      return true;
    } catch (err) {
      setError(errorMessage(err, 'That was not saved. Try again.'));
      return false;
    }
  };

  const saveCourse = (course: Course, patch: Partial<Course>, done: string) =>
    run(async () => {
      const res = await registrarPatch<{ data: Course }>(`/api/registrar/catalog/courses/${course._id}`, patch);
      setCourses((all) => all && all.map((c) => (c._id === course._id ? res.data : c)));
      return done;
    });

  const saveRules = async (patch: Partial<CatalogOptions>, done: string) => {
    await run(async () => {
      const res = await registrarPatch<{ data: CatalogOptions }>('/api/registrar/catalog/settings', patch);
      setOptions(res.data);
      if (patch.joining) await load();
      return done;
    });
  };

  const moveSubject = async (from: string, to: string) => {
    await run(async () => {
      const res = await registrarPost<{ data: { moved: number } }>('/api/registrar/catalog/subjects/move', { from, to });
      await load();
      return `${places(res.data.moved, 'course')} changed from ${from} to ${to}`;
    });
  };

  const text = search.trim().toLowerCase();
  const shown = (courses ?? []).filter(
    (c) =>
      (filter === 'all' || (filter === 'hidden') === c.hidden.length > 0) &&
      (!text || [c.title, c.courseCode, c.subject, c.instructor].some((v) => v.toLowerCase().includes(text)))
  );
  const listed = (courses ?? []).filter((c) => !c.hidden.length).length;

  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>Course catalog</h2>
        <p className={ru.subtitle}>
          {courses
            ? `Students can see ${listed} of ${places(courses.length, 'course')}. A course shows once it is switched on here, published, and has dates.`
            : 'What students can find and join.'}
        </p>
      </div>

      {mayChangeRules && (
        <div className={ru.tabRow} role="tablist">
          {(['courses', 'rules'] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => { setTab(id); setMessage(''); }}>
              {id === 'courses' ? 'Courses' : 'Rules and subjects'}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className={ru.alertError}>
          {error}
        </div>
      )}
      {message && (
        <div role="status" className={ru.alertOk}>
          {message}
        </div>
      )}

      {!courses || !options ? (
        !error && <p className={ru.muted}>Loading…</p>
      ) : tab === 'rules' ? (
        <Rules options={options} courses={courses} save={saveRules} move={moveSubject} />
      ) : (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              type="search"
              aria-label="Search courses"
              placeholder="Search by name, code, subject or teacher"
              className={`${ru.field} w-full sm:w-96`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="Show" className={ru.field} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              {FILTERS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <ul className={ru.list} aria-label="Courses">
            {shown.map((c) => {
              const facts = [
                c.courseCode,
                c.subject,
                c.levels.length ? c.levels.map((l) => (/^\d/.test(l) ? `Class ${l}` : l)).join(', ') : '',
                c.instructor,
                c.term,
                c.limit ? `${c.studentCount} of ${c.limit} places filled` : places(c.studentCount, 'student'),
              ].filter(Boolean);
              const others = c.hidden.filter((h) => h !== 'setting_off');
              return (
                <li key={c._id} className={ru.listItem}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="break-words font-semibold">
                        <Link to={`/courses/${c._id}`} className="!p-0 hover:underline">
                          {c.title}
                        </Link>
                      </p>
                      <p className="break-words text-[15px] text-ms-muted">{facts.join(', ')}</p>
                      <p className="mt-1.5 text-[15px]">
                        {c.hidden.length ? (
                          <>
                            <span className={ru.pillWarn}>Hidden</span> {c.hidden.map((h) => HIDDEN[h]).join(', ')}
                          </>
                        ) : c.closed ? (
                          <>
                            <span className={ru.pillOff}>Shown, closed</span> {CLOSED[c.closed]}
                          </>
                        ) : (
                          <>
                            <span className={ru.pillOk}>Shown</span> {joiningLabel(c.joiningNow)}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={ru.btnSecondary}
                        aria-expanded={editing === c._id}
                        aria-label={`Edit ${c.title}`}
                        onClick={() => setEditing(editing === c._id ? null : c._id)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={c.isPublic ? ru.btnSecondary : ru.btnPrimary}
                        aria-label={`${c.isPublic ? 'Hide' : 'Show'} ${c.title}`}
                        onClick={() =>
                          void saveCourse(
                            c,
                            { isPublic: !c.isPublic },
                            c.isPublic
                              ? `${c.title} is hidden from the catalog`
                              : others.length
                                ? `${c.title} is switched on, but stays hidden: ${others.map((h) => HIDDEN[h]).join(', ')}`
                                : `${c.title} is in the catalog`
                          )
                        }
                      >
                        {c.isPublic ? 'Hide' : 'Show in catalog'}
                      </button>
                    </div>
                  </div>
                  {editing === c._id && (
                    <CourseEditor
                      course={c}
                      options={options}
                      onCancel={() => setEditing(null)}
                      onSave={async (patch) => {
                        if (await saveCourse(c, patch, `${c.title} saved`)) setEditing(null);
                      }}
                    />
                  )}
                </li>
              );
            })}
            {!shown.length && (
              <li className={ru.empty}>{courses.length ? 'No courses match.' : 'No courses yet. Courses appear here when teachers create them.'}</li>
            )}
          </ul>
        </section>
      )}
    </div>
  );
}

export default RegistrarCatalog;
