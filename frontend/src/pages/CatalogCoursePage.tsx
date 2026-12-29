import React, { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import MobileTopNav from '../components/common/MobileTopNav';
import { CatalogNotice } from '../components/catalog/CatalogNotice';
import { useCatalog } from '../components/catalog/useCatalog';
import {
  CatalogCourse,
  count,
  courseDate,
  courseStatus,
  courseSummary,
  enrolledLine,
  instructorName,
  isClosed,
  isInstructor,
  joinAction,
  levelName,
  wordsFor,
} from '../components/catalog/catalogCourse';
import { CATEGORY_LABEL } from './registrar/collegeApi';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

type Viewer = { _id?: string; role?: string } | null;

const JOIN_LABEL = { enroll: 'Enroll', request: 'Ask to join', waitlist: 'Join waitlist', override: 'Enroll anyway' };

/** One sentence under the status: what it means for this person, or what to do next. */
function explain(course: CatalogCourse, viewer: Viewer) {
  if (course.isEnrolled) return "You're in this course.";
  if (isInstructor(course, viewer)) return '';
  if (course.isOnWaitlist) return 'You get a place when one opens and you are first in line.';
  if (course.hasEnrollmentRequest) return 'Your request to join is waiting for the teacher.';
  if (isClosed(course)) return `Enrollment closed on ${courseDate(course.catalog?.enrollmentDeadline)}.`;
  // A teacher this course doesn't take gets the plain sentence below.
  if (course.joinBlock && course.joinBlock.state !== 'teacher_enrollment_not_allowed') return `${course.joinBlock.message}.`;
  const action = joinAction(course, viewer);
  if (action === 'request') return 'The teacher approves each student who asks to join.';
  if (action === 'waitlist') return 'Every place is taken. Join the waitlist to get the next one.';
  if (action === 'override') return 'Every place is taken. Enrolling takes the course over its limit.';
  return action ? '' : "Teachers can't enroll in this course.";
}

/** One catalog course at its own address: what it is, when it meets, and the button to join or leave. */
const CatalogCoursePage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const { search } = useLocation();
  const { user } = useAuth();
  const { courses, mode, failed, load } = useCatalog();
  const [busy, setBusy] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const back = `/catalog${search}`;
  const words = wordsFor(mode);
  const course = courses?.find((c) => c._id === courseId);

  const change = async (path: 'enroll' | 'unenroll-self' | 'leave-waitlist', done: string) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/courses/${courseId}/${path}`, {});
      toast.success(path === 'enroll' ? data?.message || done : done);
      setConfirmingLeave(false);
      await load();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  let content: React.ReactNode;
  if (failed && !course) {
    content = (
      <CatalogNotice role="alert" heading="The course didn't load" detail="Check your connection, then try again.">
        <button type="button" onClick={() => void load()} className={ms.btnPrimary}>
          Try again
        </button>
      </CatalogNotice>
    );
  } else if (!courses) {
    content = (
      <div role="status" aria-label="Loading course" className="animate-pulse space-y-4 motion-reduce:animate-none">
        <div className="h-10 w-1/2 rounded bg-ms-sunk" />
        <div className="h-5 w-1/3 rounded bg-ms-sunk" />
        <div className="h-40 rounded bg-ms-sunk" />
      </div>
    );
  } else if (!course) {
    content = (
      <CatalogNotice heading="This course isn't in your catalog" detail="It may have been hidden, or it may be for another class. Your teacher can give you a join code.">
        <Link to="/catalog" className={ms.btnSecondary}>
          See all courses
        </Link>
      </CatalogNotice>
    );
  } else {
    const { catalog } = course;
    const action = joinAction(course, user);
    const summary = courseSummary(course);
    const canOpen = course.isEnrolled || isInstructor(course, user) || user?.role === 'admin';
    const facts = [
      [words.level, catalog?.levels?.map(levelName).join(', ')],
      ['Subject', catalog?.subject],
      ['Credits', words.credits && catalog?.creditHours ? String(catalog.creditHours) : ''],
      ['Course type', course.courseType ? CATEGORY_LABEL[course.courseType] ?? course.courseType : ''],
      [words.teacher, instructorName(course)],
      ['Department', course.department],
      ['Term', course.term],
      ['Times', course.times],
      ['Dates', [courseDate(catalog?.startDate), courseDate(catalog?.endDate)].filter(Boolean).join(' to ')],
      ['Take first', catalog?.prerequisites?.filter(Boolean).join(', ')],
      ['Topics', catalog?.tags?.filter(Boolean).join(', ')],
    ].filter(([, value]) => value);

    content = (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        <div className="min-w-0">
          <h1 className="ms-display break-words text-[36px] !leading-[1.08] sm:text-[44px]">{course.title}</h1>
          {catalog?.courseCode && <p className="mt-2 text-[17px] text-ms-muted">{catalog.courseCode}</p>}
          {summary && <p className="mt-6 max-w-[68ch] whitespace-pre-line break-words text-[17px] leading-[1.55]">{summary}</p>}
        </div>

        <aside aria-label="Joining" className="self-start rounded-lg border border-ms-line p-5 lg:sticky lg:top-6 lg:row-span-2 lg:p-6">
          <div aria-live="polite">
            <p className={ms.h3}>{courseStatus(course, user)}</p>
            <p className="mt-1 text-[16px] leading-snug text-ms-muted">
              {confirmingLeave
                ? "Leave this course? You'd have to join again to come back, and your place may be taken."
                : explain(course, user)}
            </p>
          </div>
          <dl className="mt-4 space-y-1 border-t border-ms-line pt-4 text-[16px] tabular-nums">
            <div>
              <dt className="sr-only">Places</dt>
              <dd>{enrolledLine(course)}</dd>
            </div>
            {Boolean(course.waitlistCount) && (
              <div>
                <dt className="sr-only">Waitlist</dt>
                <dd>{count(course.waitlistCount!, 'student')} waiting</dd>
              </div>
            )}
            {catalog?.enrollmentDeadline && !isClosed(course) && (
              <div>
                <dt className="inline">Enroll by </dt>
                <dd className="inline">{courseDate(catalog.enrollmentDeadline)}</dd>
              </div>
            )}
          </dl>
          <div className="mt-5 flex flex-col gap-3 empty:hidden">
            {confirmingLeave && course.isEnrolled ? (
              <>
                <button
                  type="button"
                  onClick={() => void change('unenroll-self', 'You left the course.')}
                  disabled={busy}
                  className={`${ms.btnPrimary} !bg-red-700 !text-white hover:!bg-red-800`}
                >
                  {busy ? 'Leaving…' : 'Yes, leave'}
                </button>
                <button type="button" onClick={() => setConfirmingLeave(false)} disabled={busy} className={ms.btnSecondary}>
                  Stay
                </button>
              </>
            ) : (
              <>
                {action && (
                  <button type="button" onClick={() => void change('enroll', "You're enrolled in this course.")} disabled={busy} className={ms.btnPrimary}>
                    {busy ? 'Joining…' : JOIN_LABEL[action]}
                  </button>
                )}
                {canOpen && (
                  <Link to={`/courses/${course._id}`} className={action ? ms.btnSecondary : ms.btnPrimary}>
                    Open course
                  </Link>
                )}
                {course.isEnrolled && (
                  <button type="button" onClick={() => setConfirmingLeave(true)} className={ms.btnSecondary}>
                    Leave course
                  </button>
                )}
                {course.isOnWaitlist && !course.isEnrolled && (
                  <button type="button" onClick={() => void change('leave-waitlist', 'You left the waitlist.')} disabled={busy} className={ms.btnSecondary}>
                    {busy ? 'Leaving…' : 'Leave waitlist'}
                  </button>
                )}
              </>
            )}
          </div>
        </aside>

        <section aria-labelledby="catalog-details" className="min-w-0">
          <h2 id="catalog-details" className={`${ms.h3} mb-2`}>
            Details
          </h2>
          <dl className="divide-y divide-ms-line border-y border-ms-line text-[16px] leading-snug">
            {facts.map(([label, value]) => (
              <div key={label as string} className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 py-3 sm:grid-cols-[170px_minmax(0,1fr)]">
                <dt className="text-ms-muted">{label}</dt>
                <dd className="break-words tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    );
  }

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <MobileTopNav title="Course" backButtonPath={back} backButtonLabel="Back to the catalog" />
      <div className="mx-auto w-full max-w-[1240px] px-4 pb-8 pt-[88px] sm:px-8 lg:pt-10">
        <Link to={back} className="mb-6 hidden items-center gap-2 text-[16px] font-medium text-ms-accent underline-offset-4 hover:underline lg:inline-flex">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Course catalog
        </Link>
        {content}
      </div>
    </div>
  );
};

export default CatalogCoursePage;
