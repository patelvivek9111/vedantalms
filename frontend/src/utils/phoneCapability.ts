export type PhoneBlock = {
  title: string;
  message: string;
  /** Something this person can do on a phone instead. */
  instead?: { label: string; to: string };
};

const TEACHER_ROLES = new Set(['teacher', 'teaching_assistant', 'admin']);
const OFFICE_ROLES = new Set(['registrar', 'department_admin', 'admin']);

function teacherLaptopBlock(pathname: string): PhoneBlock | null {
  if (
    pathname === '/courses/create' ||
    /^\/courses\/[^/]+\/edit$/.test(pathname) ||
    /^\/courses\/[^/]+\/gradebook$/.test(pathname) ||
    /^\/courses\/[^/]+\/rubrics$/.test(pathname) ||
    /^\/modules\/[^/]+\/edit$/.test(pathname) ||
    /^\/modules\/[^/]+\/assignments\/create$/.test(pathname) ||
    /^\/assignments\/[^/]+\/peer-reviews$/.test(pathname) ||
    /^\/courses\/[^/]+\/quizwave$/.test(pathname) ||
    pathname === '/exam-marks' ||
    pathname === '/college-marks' ||
    pathname === '/campus' ||
    pathname.startsWith('/campus/') ||
    pathname === '/welfare' ||
    pathname.startsWith('/welfare/')
  ) {
    return {
      title: 'Use a computer for this teaching task',
      message:
        'On a phone you can grade, message, take attendance, and update existing work. Creating courses, assignments, quizzes, rubrics, or modules, and opening the full gradebook, needs a laptop or desktop.',
    };
  }
  return null;
}

function studentLaptopBlock(pathname: string): PhoneBlock | null {
  if (/^\/assignments\/[^/]+\/peer-reviews\/[^/]+$/.test(pathname)) {
    return {
      title: 'Use a computer for peer reviews',
      message: 'Peer reviews need a larger screen. Open this review on a laptop or desktop.',
    };
  }
  return null;
}

function officeLaptopBlock(pathname: string, role: string): PhoneBlock | null {
  if (pathname === '/registrar' || pathname.startsWith('/registrar/')) {
    return {
      title: 'Office work needs a computer',
      message:
        'Student records, admissions, enrolment, fees, timetables, grade sign-off, and reports need a laptop or desktop. On a phone you can still use Inbox and Account.',
      ...(role === 'registrar' && { instead: { label: 'Answer help requests', to: '/help/desk' } }),
    };
  }
  return null;
}

/** Laptop-only work for the current role, following the Canvas phone split. */
export function laptopOnlyBlock(pathname: string, role?: string | null): PhoneBlock | null {
  const currentRole = String(role || '');
  if (OFFICE_ROLES.has(currentRole)) {
    const office = officeLaptopBlock(pathname, currentRole);
    if (office) return office;
  }
  if (TEACHER_ROLES.has(currentRole)) {
    const teacher = teacherLaptopBlock(pathname);
    if (teacher) return teacher;
  }
  if (currentRole === 'student') {
    return studentLaptopBlock(pathname);
  }
  return null;
}

export const PHONE_HIDDEN_COURSE_SECTIONS = new Set(['gradebook', 'rubrics']);

/** Teacher host tools that stay off the phone even when the URL does not change. */
export const PHONE_HIDDEN_TEACHER_SECTIONS = new Set(['gradebook', 'rubrics', 'quizwave']);
