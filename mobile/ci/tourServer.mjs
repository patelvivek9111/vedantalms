/** Takes simulator pictures when ci/tour.ts asks. Ends when the tour does, and fails if a check failed. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';

const APP = 'com.mysl8te.app';
const out = process.argv[2] || 'pictures';
mkdirSync(out, { recursive: true });
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { stdio: 'inherit' });

let opened = 0;
const checks = [];

const finish = (problem) => {
  if (problem) checks.push({ name: problem, ok: false, detail: '' });
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail}`);
  writeFileSync(`${out}/checks.json`, JSON.stringify(checks, null, 2));
  process.exit(checks.length && checks.every((c) => c.ok) ? 0 : 1);
};

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const name = url.searchParams.get('name') || '';
    const answer = (text = 'ok') => res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end(text);
    if (url.pathname === '/opened') return answer(String(opened++));
    if (url.pathname === '/shot') {
      simctl('io', 'booted', 'screenshot', `${out}/${name.replace(/[^\w-]/g, '')}.png`);
      return answer();
    }
    if (url.pathname === '/check') {
      checks.push({ name, ok: url.searchParams.get('ok') === '1', detail: url.searchParams.get('detail') || '' });
      return answer();
    }
    if (url.pathname === '/relaunch') {
      answer();
      setTimeout(() => {
        simctl('terminate', 'booted', APP);
        simctl('launch', 'booted', APP);
      }, 1000);
      return undefined;
    }
    if (url.pathname === '/done') {
      answer();
      return setTimeout(finish, 500);
    }
    return answer();
  })
  .listen(5066, () => simctl('launch', 'booted', APP));

setTimeout(() => {
  simctl('io', 'booted', 'screenshot', `${out}/99-stuck.png`);
  finish('the tour did not finish in time');
}, 6 * 60 * 1000);
