/**
 * Runs ci/tour.ts: starts a throwaway server with demo data, opens the app, notes results and takes pictures when the
 * tour asks. Ends when the tour does, and fails if a check failed.
 *
 *   node ci/tourServer.mjs <folder for pictures>             on a Mac, with a simulator that has the app
 *   BROWSER_URL=http://localhost:3100 node ci/tourServer.mjs <folder>   the same test in a phone-size browser
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { startBackend, stopBackend } from './backend.mjs';
import { makeFixtures } from './fixtures.mjs';

const APP = 'com.mysl8te.app';
const out = process.argv[2] || 'pictures';
mkdirSync(out, { recursive: true });
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });

const simulator = {
  launch: async () => simctl('launch', 'booted', APP),
  relaunch: async () => {
    simctl('terminate', 'booted', APP);
    simctl('launch', 'booted', APP);
  },
  picture: async (path) => simctl('io', 'booted', 'screenshot', path),
};

async function phoneSizeBrowser(url) {
  const { createRequire } = await import('node:module');
  const { chromium, devices } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const context = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1 });
  let page;
  const launch = async () => {
    const before = page;
    page = await context.newPage();
    await page.addInitScript(() => (window.print = () => undefined));
    await before?.close();
    await page.goto(url).catch(() => undefined);
  };
  return { launch, relaunch: launch, picture: (path) => page.screenshot({ path }) };
}

await startBackend();
const ids = JSON.stringify(await makeFixtures());
const phone = process.env.BROWSER_URL ? await phoneSizeBrowser(process.env.BROWSER_URL) : simulator;

let opened = 0;
const checks = [];
const finish = async (problem) => {
  if (problem) checks.push({ name: problem, ok: false, detail: '' });
  writeFileSync(`${out}/checks.json`, JSON.stringify(checks, null, 2));
  const failed = checks.filter((c) => !c.ok).length;
  console.log(`${checks.length - failed} passed, ${failed} failed`);
  await stopBackend();
  process.exit(failed || !checks.length ? 1 : 0);
};

const answers = {
  '/opened': () => String(opened++),
  '/ids': () => ids,
  '/shot': async (q) => phone.picture(`${out}/${(q.get('name') || '').replace(/[^\w-]+/g, '-')}.png`),
  '/check': (q) => {
    const c = { name: q.get('name'), ok: q.get('ok') === '1', detail: q.get('detail') || '' };
    checks.push(c);
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail}`);
  },
  '/server': (q) => (q.get('on') === '1' ? startBackend() : stopBackend()),
  '/relaunch': () => void setTimeout(() => phone.relaunch().catch((e) => finish(`could not open the app: ${e.message}`)), 800),
  '/shot-and-relaunch': (q) =>
    void setTimeout(async () => {
      await answers['/shot'](q).catch((e) => console.log('helper:', e.message));
      await phone.relaunch().catch((e) => finish(`could not open the app: ${e.message}`));
    }, 7000),
  '/done': () => void setTimeout(finish, 500),
};

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let text = 'ok';
    try {
      const answer = await answers[url.pathname]?.(url.searchParams);
      if (typeof answer === 'string') text = answer;
    } catch (error) {
      console.log('helper:', url.pathname, error.message);
    }
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end(text);
  })
  .listen(5066, () => phone.launch());

setTimeout(async () => {
  await phone.picture(`${out}/99-stuck.png`);
  await finish('the test did not finish in time');
}, 30 * 60 * 1000);
