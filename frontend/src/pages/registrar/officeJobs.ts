import { oneTypoApart } from '../../utils/oneTypoApart';
import type { OfficeItem, OfficeMenu } from './officeNav';
import type { RegistrarNavId } from './registrarMode';
import { fullName, type StudentRecord } from './sisPeopleApi';

/** Something staff come to do. `page` is the menu page it needs, so nobody is offered a job they cannot open. */
type Job = { id: string; label: string; page: RegistrarNavId; to: string; words?: string; adminOnly?: boolean };

/** A job done for one student. Without a student it opens `to`, or the student list to pick one. */
type StudentJob = Omit<Job, 'to' | 'page'> & {
  page?: RegistrarNavId;
  to?: string;
  /** Heading while picking the student. */
  pick: string;
  named: (name: string) => string;
  open: (id: string) => string;
  statuses?: StudentRecord['status'][];
};

const record = (id: string) => `/registrar/records/${id}`;

export const STUDENT_JOBS: StudentJob[] = [
  { id: 'fees', label: 'See what a student owes', words: 'fees dues bill balance receipt overdue', pick: 'Whose fees do you want to see?', named: (n) => `See what ${n} owes`, open: (id) => `${record(id)}?tab=fees`, page: 'fees', to: '/registrar/fees?tab=dues' },
  { id: 'leaving', label: 'Give a transfer certificate, or close a record', words: 'tc leave leaving left withdraw passed out alumni', pick: 'Who is leaving?', named: (n) => `Give ${n} a transfer certificate`, open: (id) => `${record(id)}/leaving`, statuses: ['enrolled', 'alumni'] },
  { id: 'class', label: 'Change a student’s class or section', words: 'move shift roll number division', pick: 'Who is changing class?', named: (n) => `Change ${n}’s class or section`, open: (id) => `${record(id)}?do=class`, statuses: ['enrolled'] },
  { id: 'certificate', label: 'Issue a certificate', words: 'bonafide character migration letter', pick: 'Who is the certificate for?', named: (n) => `Issue a certificate for ${n}`, open: (id) => `/registrar/certificates?student=${id}`, page: 'certificates', to: '/registrar/certificates' },
  { id: 'attendance', label: 'See a student’s attendance', words: 'absent present days', pick: 'Whose attendance do you want to see?', named: (n) => `See ${n}’s attendance`, open: (id) => `${record(id)}?tab=attendance` },
  { id: 'results', label: 'Print a student’s report card', words: 'results marks grades', pick: 'Whose report card do you need?', named: (n) => `See ${n}’s results and report card`, open: (id) => `${record(id)}?tab=results` },
  { id: 'family', label: 'Add or change a parent', words: 'guardian mother father phone contact family app', pick: 'Whose parent do you want to change?', named: (n) => `Change ${n}’s parents`, open: (id) => `${record(id)}?tab=family` },
  { id: 'papers', label: 'Add a student’s documents', words: 'papers birth aadhaar upload file photo', pick: 'Whose documents do you want to add?', named: (n) => `Open ${n}’s documents`, open: (id) => `${record(id)}?tab=papers` },
  { id: 'login', label: 'Give a student a login', words: 'account password sign in', pick: 'Who needs a login?', named: (n) => `Open ${n}’s login`, open: (id) => `${record(id)}?tab=details`, to: '/registrar/records?login=none' },
];

const JOBS: Job[] = [
  { id: 'admit', label: 'Admit a new student', page: 'admissions', to: '/registrar/admissions', words: 'admission enquiry application join enrol new intake offer seat' },
  { id: 'collect', label: 'Collect a payment', page: 'fees', to: '/registrar/fees?tab=collect', words: 'fees pay cash cheque upi receipt', adminOnly: true },
  { id: 'fee-setup', label: 'Set up fee plans', page: 'fees', to: '/registrar/fees?tab=setup', words: 'fees structure instalment heads concession', adminOnly: true },
  { id: 'absent', label: 'See who is absent today', page: 'attendance', to: '/registrar/attendance', words: 'attendance register present' },
  { id: 'leave', label: 'Approve student leave', page: 'attendance', to: '/registrar/attendance?tab=leave', words: 'attendance request holiday' },
  { id: 'low', label: 'Find students below 75% attendance', page: 'attendance', to: '/registrar/attendance?tab=low', words: 'shortage low' },
  { id: 'notice', label: 'Send a notice', page: 'circulars', to: '/registrar/circulars?tab=write', words: 'circular message announcement parents write sms' },
  { id: 'classes', label: 'Set up classes, subjects and teachers', page: 'timetable', to: '/registrar/timetable', words: 'section class teacher subject add' },
  { id: 'timetable', label: 'Make the timetable', page: 'timetable', to: '/registrar/timetable?tab=grid', words: 'periods weekly schedule time table' },
  { id: 'cover', label: 'Find a cover teacher', page: 'timetable', to: '/registrar/timetable?tab=cover', words: 'substitute substitution absent arrangement' },
  { id: 'exam', label: 'Set up an exam', page: 'exams', to: '/registrar/exams', words: 'date sheet test marks datesheet half yearly annual' },
  { id: 'cards', label: 'Print report cards for a class', page: 'exams', to: '/registrar/exams?tab=results', words: 'results marksheet progress' },
  { id: 'pass-mark', label: 'Change the pass mark or grading scale', page: 'exams', to: '/registrar/exams?tab=settings', words: 'report card settings grade division' },
  { id: 'promote', label: 'Move classes up at year end', page: 'year-end', to: '/registrar/year-end', words: 'promote promotion detain pass out next year new session' },
  { id: 'semester-end', label: 'Move students to the next semester', page: 'semester-end', to: '/registrar/semester-end', words: 'promote promotion end backlog graduate degree' },
  { id: 'course-choice', label: 'Approve course choices', page: 'college', to: '/registrar/college?tab=choice', words: 'college registration electives subjects credits' },
  { id: 'uni-exam', label: 'Set up a university exam', page: 'college', to: '/registrar/college?tab=exams', words: 'college hall ticket seating results marks semester' },
  { id: 'staff-add', label: 'Add or change a staff member', page: 'staff', to: '/registrar/staff', words: 'teacher employee hr' },
  { id: 'staff-leave', label: 'Approve staff leave', page: 'staff', to: '/registrar/staff?tab=leave', words: 'teacher holiday request' },
  { id: 'staff-register', label: 'Mark staff attendance', page: 'staff', to: '/registrar/staff?tab=register', words: 'teacher present absent' },
  { id: 'salary', label: 'Pay salaries', page: 'payroll', to: '/registrar/payroll', words: 'payroll payslip pf esi wages' },
  { id: 'list', label: 'Make a student list', page: 'insights', to: '/registrar/insights', words: 'export excel spreadsheet download report csv' },
  { id: 'udise', label: 'Send UDISE+ and CBSE returns', page: 'govt', to: '/registrar/govt', words: 'government loc registration' },
  { id: 'apaar', label: 'Track APAAR IDs', page: 'govt', to: '/registrar/govt?tab=apaar', words: 'abc id government' },
  { id: 'import', label: 'Import students from a spreadsheet', page: 'records', to: '/registrar/records?do=import', words: 'excel csv upload bulk' },
  { id: 'add-record', label: 'Add a student who has already joined', page: 'records', to: '/registrar/records?do=add', words: 'new record existing' },
  { id: 'left-access', label: 'See past students who can still sign in', page: 'records', to: '/registrar/records?login=left', words: 'left leavers login access account close end withdrawn' },
  { id: 'sections-on', label: 'Turn transport, hostel, library or stores on', page: 'settings', to: '/registrar/settings', words: 'module bus switch enable settings school college' },
];

export type FoundStudent = Pick<StudentRecord, '_id' | 'firstName' | 'middleName' | 'lastName' | 'admissionNumber' | 'classLevel' | 'section' | 'status'>;
export type SearchResult = { key: string; kind: 'Student' | 'Job' | 'Page'; label: string; detail?: string; to: string };

const SKIP = new Set('a an the to of for or and my is in on i how do can want need see get give'.split(' '));
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How well a query fits a label and its extra words. 0 when any word fits nothing. */
function fit(query: string[], label: string, extra = ''): number {
  if (!query.length) return 0;
  const inLabel = wordsOf(label);
  const inExtra = wordsOf(extra);
  let score = 0;
  for (const q of query) {
    const hits = (list: string[]) => (list.includes(q) ? 3 : list.some((w) => w.startsWith(q)) ? 2 : q.length >= 5 && list.some((w) => oneTypoApart(q, w)) ? 1 : 0);
    const best = Math.max(hits(inLabel) * 2, hits(inExtra));
    if (!best) return 0;
    score += best;
  }
  return score / query.length;
}

const JOB_WORDS = [...new Set([...JOBS, ...STUDENT_JOBS].flatMap((j) => wordsOf(`${j.label} ${j.words || ''}`)))];
const isJobWord = (w: string) => SKIP.has(w) || (w.length >= 2 && JOB_WORDS.some((j) => (w.length < 3 ? j === w : j.startsWith(w))));

/**
 * Split "meera fees" into who and what. When every word could be a job ("bill"),
 * the whole text is also tried as a name.
 */
export function readQuery(text: string): { who: string; what: string[] } {
  const raw = text.trim().split(/\s+/).filter(Boolean);
  const job = (r: string) => wordsOf(r).length > 0 && wordsOf(r).every(isJobWord);
  const who = raw.filter((r) => !job(r));
  return { who: (who.length ? who : raw).join(' '), what: who.length ? raw.filter(job).flatMap(wordsOf).filter((w) => !SKIP.has(w)) : [] };
}

const canOpen = (menu: OfficeMenu, page: RegistrarNavId) => menu.allowed.some((i) => i.id === page);
const jobTo = (j: StudentJob) => j.to || `/registrar/records?job=${j.id}`;

/** What the search box offers, best first: students, jobs for them, then jobs and pages. */
export function searchOffice(text: string, menu: OfficeMenu, students: FoundStudent[], role: string): SearchResult[] {
  const query = wordsOf(text).filter((w) => !SKIP.has(w));
  if (!query.length) return [];
  const { what } = readQuery(text);
  const out: SearchResult[] = [];

  const people = [...students].sort((a, b) => Number(b.status === 'enrolled') - Number(a.status === 'enrolled'));
  const allowedStudentJobs = STUDENT_JOBS.filter((j) => !j.page || canOpen(menu, j.page));
  const forStudent = (s: FoundStudent, max: number, words: string[]) =>
    allowedStudentJobs
      .filter((j) => !j.statuses || j.statuses.includes(s.status))
      .map((j) => ({ j, score: words.length ? fit(words, j.label, j.words) : 1 }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, max)
      .map(({ j }) => ({ key: `${s._id}-${j.id}`, kind: 'Job' as const, label: j.named(fullName(s as StudentRecord)), to: j.open(s._id) }));
  const row = (s: FoundStudent): SearchResult => ({
    key: s._id,
    kind: 'Student',
    label: fullName(s as StudentRecord),
    detail: [s.classLevel && `Class ${s.classLevel}${s.section ? `-${s.section}` : ''}`, s.admissionNumber, s.status !== 'enrolled' && 'no longer here'].filter(Boolean).join(' · '),
    to: record(s._id),
  });

  if (what.length) {
    // "meera fees": the job is what they came for, so it goes above the student.
    for (const s of people.slice(0, 3)) out.push(...forStudent(s, 2, what), row(s));
  } else {
    out.push(...people.slice(0, 5).map(row));
    if (people.length === 1) out.push(...forStudent(people[0], 3, []));
  }

  const jobs = [
    ...JOBS.filter((j) => canOpen(menu, j.page) && (!j.adminOnly || role === 'admin')),
    ...allowedStudentJobs.filter(() => canOpen(menu, 'records')).map((j) => ({ ...j, to: jobTo(j) })),
  ].map((j) => ({ key: `job-${j.id}`, kind: 'Job' as const, label: j.label, to: j.to, score: fit(query, j.label, j.words) }));
  const pages = menu.allowed.map((i: OfficeItem) => ({ key: `page-${i.id}`, kind: 'Page' as const, label: i.label, to: i.to, score: fit(query, i.label) }));
  const rest = [...jobs, ...pages]
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ score: _score, ...r }) => r);
  return [...out, ...rest];
}
