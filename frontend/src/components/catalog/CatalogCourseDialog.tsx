import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import BaseModal from '../common/BaseModal';
import { ms } from '../../styles/ms';
import {
  CatalogCourse,
  count,
  courseDate,
  courseSummary,
  enrolledLine,
  instructorName,
  isClosed,
  isInstructor,
  joinAction,
  subjectLine,
} from './catalogCourse';

interface CatalogCourseDialogProps {
  course: CatalogCourse;
  viewer: { _id?: string; role?: string } | null;
  busy: boolean;
  onClose: () => void;
  onEnroll: () => void;
  onLeave: () => void;
  onLeaveWaitlist: () => void;
}

const JOIN_LABEL = { enroll: 'Enroll', request: 'Ask to join', waitlist: 'Join waitlist', override: 'Enroll anyway' };

function statusText(course: CatalogCourse, viewer: CatalogCourseDialogProps['viewer']) {
  if (course.isEnrolled) return "You're enrolled in this course.";
  if (isInstructor(course, viewer)) return 'You teach this course.';
  if (course.isOnWaitlist) {
    return `You're ${course.waitlistPosition ? `number ${course.waitlistPosition} ` : ''}on the waitlist.`;
  }
  if (course.hasEnrollmentRequest) return 'Your request to join is waiting for the instructor.';
  if (isClosed(course)) return `Enrollment closed on ${courseDate(course.catalog?.enrollmentDeadline)}.`;
  // A teacher this course doesn't take gets the plain sentence below.
  if (course.joinBlock && course.joinBlock.state !== 'teacher_enrollment_not_allowed') return `${course.joinBlock.message}.`;
  const action = joinAction(course, viewer);
  if (action === 'request') return 'The teacher approves each student who asks to join.';
  if (action === 'waitlist') return 'This course is full. You can join the waitlist.';
  if (action === 'override') return 'This course is full. Enrolling takes it over its limit.';
  if (!action) return "Teachers can't enroll in this course.";
  return '';
}

/** Everything about one catalog course, with the button to join or leave it. */
export function CatalogCourseDialog({ course, viewer, busy, onClose, onEnroll, onLeave, onLeaveWaitlist }: CatalogCourseDialogProps) {
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const { catalog } = course;
  const action = joinAction(course, viewer);
  const canOpen = course.isEnrolled || isInstructor(course, viewer) || viewer?.role === 'admin';
  const leaving = confirmingLeave && Boolean(course.isEnrolled);
  const summary = courseSummary(course);
  const status = leaving
    ? "Leave this course? You'd have to enroll again to come back, and your place may be taken."
    : statusText(course, viewer);

  const facts = [
    ['Course code', catalog?.courseCode],
    ['Subject', subjectLine(course)],
    ['For', catalog?.levels?.map((level) => (/^\d/.test(level) ? `Class ${level}` : level)).join(', ')],
    ['Instructor', instructorName(course)],
    ['Dates', [courseDate(catalog?.startDate), courseDate(catalog?.endDate)].filter(Boolean).join(' to ')],
    ['Enroll by', courseDate(catalog?.enrollmentDeadline)],
    ['Places', enrolledLine(course)],
    ['Waitlist', course.waitlistCount ? `${count(course.waitlistCount, 'student')} waiting` : ''],
    ['Take first', catalog?.prerequisites?.filter(Boolean).join(', ')],
    ['Topics', catalog?.tags?.filter(Boolean).join(', ')],
  ].filter(([, value]) => value);

  return (
    <BaseModal
      isOpen
      onClose={onClose}
      title={course.title}
      size="xl"
      ariaLabelledBy="catalog-course-title"
      overlayClassName="ms-theme ms-app"
      className="!bg-ms-page"
      headerClassName="!border-ms-line"
      closeOnOverlayClick={!busy}
      closeOnEscape={!busy}
    >
      {summary && <p className="mb-5 whitespace-pre-line break-words text-[17px] leading-[1.55] text-ms-ink">{summary}</p>}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-[16px] leading-snug">
        {facts.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-ms-muted">{label}</dt>
            <dd className="break-words tabular-nums text-ms-ink">{value}</dd>
          </React.Fragment>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-ms-line pt-5">
        <p className="min-w-[200px] flex-1 text-[16px] leading-snug text-ms-muted" aria-live="polite">
          {status}
        </p>
        {leaving ? (
          <>
            <button type="button" onClick={() => setConfirmingLeave(false)} disabled={busy} className={ms.btnSecondary}>
              Stay
            </button>
            <button
              type="button"
              onClick={onLeave}
              disabled={busy}
              className={`${ms.btnPrimary} !bg-red-700 !text-white hover:!bg-red-800`}
            >
              {busy ? 'Leaving…' : 'Yes, leave'}
            </button>
          </>
        ) : (
          <>
            {course.isEnrolled && (
              <button type="button" onClick={() => setConfirmingLeave(true)} className={ms.btnSecondary}>
                Leave course
              </button>
            )}
            {course.isOnWaitlist && !course.isEnrolled && (
              <button type="button" onClick={onLeaveWaitlist} disabled={busy} className={ms.btnSecondary}>
                {busy ? 'Leaving…' : 'Leave waitlist'}
              </button>
            )}
            {canOpen && (
              <Link to={`/courses/${course._id}`} className={action ? ms.btnSecondary : ms.btnPrimary}>
                Open course
              </Link>
            )}
            {action && (
              <button type="button" onClick={onEnroll} disabled={busy} className={ms.btnPrimary}>
                {busy ? 'Joining…' : JOIN_LABEL[action]}
              </button>
            )}
          </>
        )}
      </div>
    </BaseModal>
  );
}
