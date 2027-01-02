/** The throwaway server the test uses, so that the test can also take it away. */
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
let server = null;

export async function startBackend() {
  const log = openSync('/tmp/server.log', 'a');
  server = spawn(process.execPath, ['--require', './mobile/ci/noCookies.cjs', 'server.js'], { cwd: root, env: { ...process.env, PORT: '5055' }, stdio: ['ignore', log, log] });
  for (let i = 0; i < 90; i += 1) {
    const up = await fetch('http://localhost:5055/api/app/version').then((r) => r.ok).catch(() => false);
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('The test server did not start. See /tmp/server.log.');
}

export function stopBackend() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.once('exit', resolve);
    server.kill('SIGKILL');
    server = null;
    return undefined;
  });
}
