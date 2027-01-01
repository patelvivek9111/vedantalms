/**
 * Walks through the app on a simulator and asks ci/tourServer.mjs for a picture at each stop.
 * Only in test builds: main.ts loads it when VITE_APP_TOUR is set, and a store build leaves it out.
 */
import { goTo } from '../src/navigation';
import { Native } from '../src/native';

const HELPER = 'http://localhost:5066';
const PASSWORD = 'password123';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ask = (path: string) => fetch(`${HELPER}${path}`).then((r) => r.text());
const shot = async (name: string, settle = 2500) => {
  await wait(settle);
  await ask(`/shot?name=${name}`);
};
const check = (name: string, ok: boolean, detail = '') =>
  ask(`/check?name=${encodeURIComponent(name)}&ok=${ok ? 1 : 0}&detail=${encodeURIComponent(detail)}`);

async function find<T extends Element>(selector: string, text = ''): Promise<T> {
  for (let i = 0; i < 120; i += 1) {
    const match = [...document.querySelectorAll<T>(selector)].find((el) => (el.textContent || '').includes(text));
    if (match) return match;
    await wait(250);
  }
  throw new Error(`Not on screen: ${selector} ${text}`);
}

async function type(selector: string, value: string) {
  const input = await find<HTMLInputElement>(selector);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function signIn(email: string) {
  await type('#email-address', email);
  await type('#password', PASSWORD);
  (await find<HTMLButtonElement>('button[type=submit]')).click();
  for (let i = 0; i < 80 && location.pathname === '/login'; i += 1) await wait(250);
}

/** Signs out with the app's own button, then opens the app again for the next stop. */
async function signOut() {
  const shown = (el: HTMLElement) => el.getClientRects().length > 0;
  const buttons = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(shown);
  const logOut = () => buttons('button, a').find((el) => /^(log ?out|sign out)$/i.test((el.textContent || '').trim()));
  if (!logOut()) buttons('[aria-label="Open account menu"], [aria-label="Open menu"]')[0]?.click();
  for (let i = 0; i < 20 && !logOut(); i += 1) await wait(250);
  logOut()?.click();
  for (let i = 0; i < 40 && location.pathname !== '/login'; i += 1) await wait(250);
  await check('signs out', location.pathname === '/login', location.pathname);
  await ask('/relaunch');
}

/** One entry for each time the app opens. */
const stops: (() => Promise<unknown>)[] = [
  async () => {
    await find('#school-search');
    await shot('01-find-your-school');
    await type('#school-search', 'MySL');
    await find('li button');
    await shot('02-school-results', 1000);
    (await find<HTMLButtonElement>('li button')).click();
    await find('#email-address');
    await shot('03-sign-in');
    await signIn('vikram.desai@student.demo.vidyalms.com');
    await check('student signs in', location.pathname === '/dashboard', location.pathname);
    await shot('04-student-dashboard', 4000);
    goTo('/courses');
    await shot('05-student-course', 4000);
    goTo('/calendar');
    await shot('06-student-calendar', 4000);
    await ask('/relaunch');
  },
  async () => {
    for (let i = 0; i < 60 && location.pathname === '/'; i += 1) await wait(250);
    await check('still signed in after the app was closed', location.pathname === '/dashboard', location.pathname);
    document.documentElement.classList.add('dark');
    document.body.classList.add('dark');
    await shot('07-student-dark');
    const link = document.createElement('a');
    const text = 'Science homework\n\nDraw and label a plant cell.';
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    link.download = 'Science homework.txt';
    link.click();
    URL.revokeObjectURL(link.href);
    await shot('08-file-viewer', 4000);
    await ask('/relaunch');
  },
  async () => {
    await wait(4000);
    void Native.print();
    await shot('09-print', 5000);
    await signOut();
  },
  async () => {
    await find('#email-address');
    await check('school is remembered after signing out', true);
    await signIn('teacher@vidyalms.com');
    await shot('10-teacher-dashboard', 4000);
    goTo('/courses');
    await shot('11-teacher-course', 4000);
    goTo('/inbox');
    await shot('12-teacher-inbox', 4000);
    await signOut();
  },
  async () => {
    await find('#email-address');
    await signIn('parent@vidyalms.com');
    await check('parent signs in', location.pathname === '/parent', location.pathname);
    await shot('13-parent-home', 4000);
    await signOut();
  },
  async () => {
    await wait(1000);
    await check('nothing is kept after signing out', (await Native.getToken()).value === null);
    await ask('/done');
  },
];

export async function tour() {
  const stop = stops[Number(await ask('/opened'))];
  try {
    await stop?.();
  } catch (error) {
    await check('tour', false, String(error));
    await shot('99-problem', 0);
    await ask('/done');
  }
}
