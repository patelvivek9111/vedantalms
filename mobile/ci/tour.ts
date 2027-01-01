/**
 * Uses the whole app on a simulator the way a student, a teacher and a parent would, and asks ci/tourServer.mjs to
 * note each result and take pictures. Only in test builds: main.ts loads it when VITE_APP_TOUR is set, and a store
 * build leaves it out.
 */
import { goTo } from '../src/navigation';
import { Native } from '../src/native';

const HELPER = 'http://localhost:5066';
const PASSWORD = 'password123';
const STUDENT = 'vikram.desai@student.demo.vidyalms.com';
const TEACHER = 'teacher@vidyalms.com';
const PARENT = 'parent@vidyalms.com';

type Ids = Record<'courseId' | 'threadId' | 'homeworkId' | 'quizId' | 'conversationId', string>;
let ids: Ids;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ask = (path: string) => fetch(`${HELPER}${path}`).then((r) => r.text());
const shot = async (name: string, settle = 1200) => {
  await wait(settle);
  await ask(`/shot?name=${name}`);
};
const check = (name: string, ok: boolean, detail = '') =>
  ask(`/check?name=${encodeURIComponent(name)}&ok=${ok ? 1 : 0}&detail=${encodeURIComponent(detail.slice(0, 1800))}`);

// ---- what went wrong behind the screen -------------------------------------------------------------------------

let problems: string[] = [];
/** The last requests, with 0 for one that got no answer. */
const requests: string[] = [];

function watchForProblems(): void {
  window.addEventListener('error', (e) => problems.push(`error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => problems.push(`error: ${e.reason?.message || e.reason}`));
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    const started = Date.now();
    this.addEventListener('loadend', () => {
      requests.push(`${this.status} ${String(url).replace(/^https?:\/\/[^/]+/, '').slice(0, 50)} ${Date.now() - started}ms`);
      if (this.status >= 400) problems.push(`${this.status} ${method} ${String(url).replace(/^https?:\/\/[^/]+/, '')}`);
    });
    return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof open;
  // A question from the browser would stop the test, so it is answered with yes.
  window.confirm = () => true;
}

// ---- finding and using things on the screen --------------------------------------------------------------------

const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const label = (el: Element) => `${el.getAttribute('aria-label') || ''} ${(el.textContent || '').trim()}`.trim();

async function until<T>(what: string, look: () => T | null | undefined | false, seconds = 45): Promise<T> {
  for (let i = 0; i < seconds * 5; i += 1) {
    const found = look();
    if (found) return found;
    await wait(200);
  }
  throw new Error(`Not on screen: ${what}`);
}

const find = (selector: string, text: RegExp = /(?:)/, seconds?: number) =>
  until(
    `${selector} ${text}`,
    () => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => shown(el) && text.test(label(el))),
    seconds
  );

/** Everything written on the screen, with what is typed in boxes. */
const written = () => [document.body.innerText, ...[...document.querySelectorAll('textarea')].map((t) => t.value)].join('\n');
const sees = (text: RegExp, seconds?: number) => until(String(text), () => text.test(written()), seconds);

async function tap(selector: string, text?: RegExp): Promise<void> {
  const el = await find(selector, text);
  await until(`${selector} ${text} to be ready`, () => !(el as HTMLButtonElement).disabled);
  el.scrollIntoView({ block: 'center' });
  await wait(150);
  // A person can't press something that is covered, so neither may the test.
  const box = el.getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (top && !el.contains(top) && !top.contains(el) && !top.closest('label')) {
    throw new Error(`${text || selector} is covered by ${top.tagName} ${(top.className || '').toString().slice(0, 80)}`);
  }
  el.click();
  await wait(300);
}

async function type(selector: string, value: string): Promise<void> {
  const el = await find(selector);
  el.scrollIntoView({ block: 'center' });
  if (el instanceof HTMLSelectElement) {
    // The choices may still be on their way. Not focused, because that opens the phone's own list over the screen.
    await until(`the choice ${value} in ${selector}`, () => [...el.options].some((o) => o.value === value));
  } else {
    el.focus();
  }
  if (el.isContentEditable) {
    document.execCommand('insertText', false, value);
  } else {
    const kind = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  }
  await wait(200);
}

/** The phone's own file picker can't be pressed from here, so the file is handed to the page directly. */
async function attach(name: string): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 300;
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#9fd3a8';
  draw.fillRect(0, 0, 300, 300);
  draw.fillStyle = '#0f5060';
  draw.fillRect(110, 110, 80, 80);
  const picture = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'));
  const input = await until('a place to add a file', () => document.querySelector<HTMLInputElement>('input[type=file]'));
  const files = new DataTransfer();
  files.items.add(new File([picture], name, { type: 'image/png' }));
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function open(path: string): Promise<void> {
  // Leaving first makes sure the screen is loaded fresh from the server.
  goTo('/help');
  await wait(500);
  goTo(path);
  await wait(1200);
}

// ---- results ---------------------------------------------------------------------------------------------------

/** What helps to explain a failure. Never the sign-in itself. */
async function state(): Promise<string> {
  const saved = await Native.getToken().then((t) => (t.value ? 'saved' : 'none'), (e) => `unreadable: ${e.message}`);
  const inUse = sessionStorage.getItem('lms_auth_token') ? 'in use' : 'not in use';
  const buttons = [...document.querySelectorAll('button')].filter(shown).map(label).join(', ').slice(0, 300);
  const pictures = [...document.querySelectorAll('img')].filter(shown).map((i) => `${i.src.slice(0, 60)} ${i.naturalWidth}`).join(', ');
  return `sign-in ${saved}, ${inUse} | requests ${requests.slice(-8).join(', ')} | pictures ${pictures} | buttons ${buttons}`;
}

/** One thing a person does. A failure is noted with a picture, and the test goes on. */
async function step(name: string, work: () => Promise<unknown>): Promise<void> {
  problems = [];
  try {
    await work();
    await check(name, true, problems.join('; '));
  } catch (error) {
    await check(name, false, `${(error as Error).message} | at ${location.pathname} | ${problems.join('; ')} | ${await state()}`);
    await shot(`problem-${name}`, 0);
  }
}

/** Opens screens one by one and looks for errors, failed requests and content wider than the phone. */
async function look(role: string, screens: Record<string, string>): Promise<void> {
  for (const [name, path] of Object.entries(screens)) {
    await step(`${role}: ${name} screen`, async () => {
      goTo(path);
      await wait(2200);
      await ask(`/shot?name=${role}-${name}`);
      if (['/login', '/find-school'].includes(location.pathname)) throw new Error('Nobody is signed in');
      const extra = document.documentElement.scrollWidth - window.innerWidth;
      if (extra > 1) throw new Error(`${extra} points too wide`);
      const text = document.body.innerText;
      const bad = text.match(/.*(something went wrong|failed to|could not load|couldn.t load|page not found|unexpected error).*/i);
      if (bad) throw new Error(`The screen says: ${bad[0]}`);
      if (text.trim().length < 20) throw new Error('The screen is empty');
      if (problems.length) throw new Error(problems.join('; '));
    });
  }
}

async function signIn(email: string): Promise<void> {
  await type('#email-address', email);
  await type('#password', PASSWORD);
  await tap('button[type=submit]');
  await until('the first screen', () => location.pathname !== '/login');
}

/** Signs out with the app's own button, then opens the app again for the next stop. */
async function signOut(role: string): Promise<void> {
  await step(`${role}: signs out`, async () => {
    goTo(role === 'parent' ? '/parent' : '/dashboard');
    await wait(1500);
    const logOut = () =>
      [...document.querySelectorAll<HTMLElement>('button, a')].find((el) => shown(el) && /^(log ?out|sign out)$/i.test((el.textContent || '').trim()));
    if (!logOut()) await tap('[aria-label="Open account menu"]');
    (await until('the log out button', logOut)).click();
    await until('the sign-in page', () => location.pathname === '/login');
    if ((await Native.getToken()).value !== null) throw new Error('The phone still has the sign-in');
  });
  await ask('/relaunch');
}

const inCourse = (section: string) => `/courses/${ids.courseId}/${section}`;

// ---- the stops, one for each time the app opens ----------------------------------------------------------------

const stops: (() => Promise<unknown>)[] = [
  async () => {
    let signedIn = false;
    await step('student: finds the school and signs in', async () => {
      // The first start on a busy Mac can take minutes.
      await find('#school-search', undefined, 240);
      await shot('01-find-your-school');
      await type('#school-search', 'MySL');
      await find('li button');
      await shot('02-school-results', 500);
      await tap('li button');
      await find('#email-address');
      await shot('03-sign-in');
      await type('#email-address', STUDENT);
      await type('#password', 'wrong password');
      await tap('button[type=submit]');
      await sees(/invalid|incorrect|wrong|didn.t match|try again/i);
      await signIn(STUDENT);
      if (location.pathname !== '/dashboard') throw new Error(location.pathname);
      await shot('04-student-dashboard', 2500);
      signedIn = true;
    });
    // Without a sign-in every later check would fail for the same reason.
    await ask(signedIn ? '/relaunch' : '/done');
  },
  async () => {
    await step('student: still signed in after the app was closed', async () => {
      await until('the dashboard', () => location.pathname === '/dashboard');
      await sees(/Welcome back, Vikram/);
      if (!(await Native.getToken()).value) throw new Error('The phone did not save the sign-in');
    });
    await look('student', {
      course: `/courses/${ids.courseId}`,
      modules: inCourse('modules'),
      pages: inCourse('pages'),
      assignments: inCourse('assignments'),
      quizzes: inCourse('quizzes'),
      discussions: inCourse('discussions'),
      announcements: inCourse('announcements'),
      polls: inCourse('polls'),
      groups: inCourse('groups'),
      meetings: inCourse('meetings'),
      attendance: inCourse('attendance'),
      grades: inCourse('grades'),
      people: inCourse('people'),
      syllabus: inCourse('syllabus'),
      calendar: '/calendar',
      todo: '/todo',
      inbox: '/inbox',
      'all-groups': '/groups',
      'quizwave-join': '/quizwave/join',
      account: '/account',
      help: '/help',
    });
    await step('student: hands in homework with a picture', async () => {
      await open(`/assignments/${ids.homeworkId}/view`);
      await sees(/Plant cell drawing/);
      await attach('plant-cell.png');
      await sees(/plant-cell\.png/);
      await until('the upload to finish', () => !/uploading|\d+%/i.test(document.body.innerText));
      await type('#question-0-answer', 'The wall, the nucleus and the vacuole.');
      await shot('05-homework');
      await tap('button', /^Submit$/);
      await sees(/turned in|submitted/i);
      await open(`/assignments/${ids.homeworkId}/view`);
      await sees(/turned in|submitted/i);
      await sees(/plant-cell\.png/);
      await shot('06-homework-handed-in');
    });
    await step('student: opens the handed-in picture', async () => {
      await tap('button, a', /^(Preview )?Preview$|^Preview .*plant-cell/);
      await until('the picture', () => [...document.querySelectorAll('img')].some((i) => shown(i) && i.naturalWidth === 300));
      await shot('07-picture');
    });
    await step('student: takes a timed quiz and sees the score', async () => {
      await open(`/assignments/${ids.quizId}/view`);
      await tap('button', /^Start quiz$/);
      await sees(/remaining/i);
      await tap('label[for="question-0-option-1"]');
      await tap('label[for="question-1-option-0"]');
      await shot('08-quiz');
      await tap('button', /^Submit quiz$/);
      await sees(/✓ Correct/);
      await sees(/✗ Incorrect/);
      await shot('09-quiz-result');
    });
    await step('student: replies in a discussion', async () => {
      await open(`/courses/${ids.courseId}/threads/${ids.threadId}`);
      await tap('button', /^Add your reply$/);
      await type('[contenteditable=true]', 'Half of a roti is one over two.');
      await tap('button', /^Post Reply$/);
      await sees(/Half of a roti is one over two/);
      await until('the reply box to close', () => !document.querySelector('[contenteditable=true]'));
      await shot('10-discussion');
    });
    await step('student: answers a message', async () => {
      await open(`/inbox?c=${ids.conversationId}`);
      await sees(/Can you share your lab notes/);
      await tap('button', /^Reply$/);
      await type('#reply-message', 'Yes, I will bring them tomorrow.');
      await tap('button', /^Send reply/);
      await until('the message in the conversation', () => !document.querySelector('#reply-message') && /bring them tomorrow/.test(document.body.innerText));
      await shot('11-message');
    });
    await step('student: reports a message', async () => {
      await tap('button', /^Report or block Ananya Iyer/);
      await shot('12-report-menu', 500);
      await tap('button', /^Report this message$/);
      await tap('label', /Bullying or threats/);
      await tap('button', /^(Send|Report|Send report)$/);
      await sees(/Your school will look at it/);
    });
    await step('student: blocks and unblocks a person', async () => {
      await tap('button', /^Report or block Ananya Iyer/);
      await tap('button', /^Block Ananya Iyer$/);
      await tap('button', /^Block$/);
      await wait(1000);
      goTo('/account');
      await wait(1500);
      if (!/Blocked people/.test(document.body.innerText)) await tap('button, a', /^Settings$/);
      await sees(/Blocked people/);
      await sees(/Ananya Iyer/);
      await tap('button', /^Unblock/);
      await until('the name to go', () => !/Ananya Iyer/.test(document.body.innerText));
    });
    await step('student: dark look', async () => {
      goTo('/dashboard');
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark');
      await shot('13-dark', 2000);
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark');
    });
    await ask('/server?on=0');
    await step('lost connection: the app says so and stays signed in', async () => {
      goTo(inCourse('assignments'));
      await wait(4000);
      if (location.pathname === '/login') throw new Error('The app signed the person out');
      await shot('14-lost-connection', 0);
    });
    await ask('/relaunch');
  },
  async () => {
    await step('lost connection: opens with a message and continues when it is back', async () => {
      await sees(/You're offline/, 30);
      await shot('15-offline');
    });
    await ask('/server?on=1');
    await step('lost connection: Try again opens the app', async () => {
      // Opens the app's first page again, which is the next stop.
      await tap('button', /^Try again$/);
    });
    // Only gets here when the page didn't open again.
    await wait(5000);
    await ask('/relaunch');
  },
  async () => {
    await step('lost connection: back on the same account', async () => {
      await until('the dashboard', () => location.pathname === '/dashboard');
      await sees(/Welcome back, Vikram/);
    });
    // The phone pauses the page behind its own screens, so the helper takes the picture and opens the app again.
    await ask('/shot-and-relaunch?name=16-file-viewer');
    await step('opens a file in the phone viewer', async () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['Science homework\n\nDraw and label a plant cell.'], { type: 'text/plain' }));
      link.download = 'Science homework.txt';
      link.click();
      await wait(1000);
      if (/could not be opened/i.test(document.body.innerText)) throw new Error('The file could not be opened');
    });
  },
  async () => {
    await until('the dashboard', () => location.pathname === '/dashboard');
    await wait(1500);
    await ask('/shot-and-relaunch?name=17-print');
    await step('opens the phone print screen', async () => {
      const failed = await Promise.race([Native.print().then(() => '', (e) => e.message), wait(1000)]);
      if (failed) throw new Error(failed);
    });
  },
  async () => {
    await until('the dashboard', () => location.pathname === '/dashboard');
    await signOut('student');
  },
  async () => {
    await step('teacher: signs in, with the school remembered', async () => {
      await find('#email-address');
      await signIn(TEACHER);
      await sees(/Published courses/);
      await shot('20-teacher-dashboard', 2500);
    });
    await look('teacher', {
      course: `/courses/${ids.courseId}`,
      modules: inCourse('modules'),
      pages: inCourse('pages'),
      assignments: inCourse('assignments'),
      quizzes: inCourse('quizzes'),
      discussions: inCourse('discussions'),
      announcements: inCourse('announcements'),
      polls: inCourse('polls'),
      groups: inCourse('groups'),
      meetings: inCourse('meetings'),
      attendance: inCourse('attendance'),
      people: inCourse('people'),
      syllabus: inCourse('syllabus'),
      quizwave: inCourse('quizwave'),
      homework: `/assignments/${ids.homeworkId}/view`,
      calendar: '/calendar',
      inbox: '/inbox',
      'class-register': '/class-register',
      'parent-messages': '/parent-messages',
      account: '/account',
    });
    await step('teacher: takes attendance', async () => {
      await open(inCourse('attendance'));
      await tap('button', /^Set attendance to Present for Vikram Desai/);
      await tap('button', /^Set attendance to Absent for Arjun Menon/);
      await wait(1500);
      await open(inCourse('attendance'));
      const count = (name: string) => Number((document.body.innerText.match(new RegExp(`(\\d+)\\s+${name}`)) || [])[1]);
      await until('one present and one absent', () => count('Present') === 1 && count('Absent') === 1);
      await shot('21-attendance');
    });
    await step('teacher: grades the homework', async () => {
      await open(`/assignments/${ids.homeworkId}/grade`);
      await tap('button, [role=button]', /grade submission from vikram desai/i);
      await sees(/The wall, the nucleus and the vacuole/);
      await sees(/plant-cell\.png/);
      await type('#grade-0', '18');
      await type('#feedback', 'Clear labels. Well done.');
      await shot('22-grading');
      await tap('button', /^Save & Release/);
      await wait(2500);
    });
    await step('teacher: posts an announcement', async () => {
      await open(inCourse('announcements'));
      await tap('button', /^Create announcement$/);
      await type('#announcement-title', 'Bring your lab coat');
      await type('#announcement-body', 'We are in the lab on Monday.');
      await tap('button', /^(Save|Publish|Post)$/);
      await until('the form to close', () => !document.querySelector('#announcement-title'));
      await sees(/Bring your lab coat/);
      await shot('23-announcement');
    });
    await step('teacher: writes to a student', async () => {
      await open('/inbox');
      await tap('[aria-label="New message"]');
      await type('#compose-to', 'Vikram');
      await shot('24-choose-person');
      await tap('[role=option], li button, button', /Vikram Desai/);
      await type('#compose-subject', 'Your drawing');
      await type('#compose-message', 'Please bring it to class.');
      await tap('button', /^Send message/);
      await until('the message window to close', () => !document.querySelector('#compose-message'));
    });
    await signOut('teacher');
  },
  async () => {
    await step('student: sees the grade, the feedback, the announcement and the message', async () => {
      await find('#email-address');
      await signIn(STUDENT);
      await open(`/assignments/${ids.homeworkId}/view`);
      await sees(/\b18\b/);
      await sees(/Clear labels\. Well done/);
      await shot('30-graded');
      await open(inCourse('announcements'));
      await sees(/Bring your lab coat/);
      await open('/inbox');
      await sees(/Your drawing/);
    });
    await signOut('student');
  },
  async () => {
    await step('parent: signs in and sees the child', async () => {
      await find('#email-address');
      await signIn(PARENT);
      await sees(/Hello, Meera/);
      await sees(/Riya Nair/);
      await sees(/Today: Present/);
      await sees(/Parents meeting on Saturday/);
      await shot('40-parent-home');
    });
    for (const [value, name] of [
      ['fees', 'Fees'], ['results', 'Report card'], ['conduct', 'Conduct and health'], ['bus', 'Bus'], ['campus', 'Hostel and library'],
      ['attendance', 'Attendance'], ['timetable', 'Timetable'], ['leave', 'Leave'], ['messages', 'Messages'], ['consent', 'Consent'],
    ]) {
      await step(`parent: ${name}`, async () => {
        await type('[aria-label="Section"]', value);
        await shot(`parent-${value}`, 1800);
        const extra = document.documentElement.scrollWidth - window.innerWidth;
        if (extra > 1) throw new Error(`${extra} points too wide`);
        const bad = document.body.innerText.match(/.*(something went wrong|could not load).*/i);
        if (bad) throw new Error(`The screen says: ${bad[0]}`);
        if (problems.length) throw new Error(problems.join('; '));
      });
    }
    await step('parent: asks for leave', async () => {
      await type('[aria-label="Section"]', 'leave');
      await type('[aria-label="Reason"]', 'Doctor visit');
      await tap('button', /^Send$/);
      await sees(/Sent to the class teacher/);
      await sees(/Waiting/);
      await shot('41-parent-leave');
    });
    await step('parent: writes to a teacher', async () => {
      await type('[aria-label="Section"]', 'messages');
      await tap('button', /^Message a teacher$/);
      await type('[aria-label="Course"]', ids.courseId);
      await type('[aria-label="Subject"]', 'Maths sheet');
      await type('[aria-label="Message"]', 'Riya missed the maths sheet.');
      await tap('button', /^Send$/);
      await until('the conversation', () => !document.querySelector('[aria-label="Course"]') && /missed the maths sheet/.test(document.body.innerText));
      await shot('42-parent-message');
    });
    await signOut('parent');
  },
  async () => {
    await step('nothing opens after signing out', async () => {
      await wait(1500);
      goTo('/dashboard');
      await until('the sign-in page', () => location.pathname === '/login');
    });
    await ask('/done');
  },
];

export async function tour(): Promise<void> {
  watchForProblems();
  const stop = stops[Number(await ask('/opened'))];
  ids = JSON.parse(await ask('/ids'));
  try {
    await stop?.();
  } catch (error) {
    await check('the test itself', false, String(error));
    await shot('99-problem', 0);
    await ask('/relaunch');
  }
}
