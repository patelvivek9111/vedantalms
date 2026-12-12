/**
 * Run Playwright Student View browser E2E with FE flag forced on.
 * Uses a dedicated Vite port so a reused :3000 server without VITE_STUDENT_VIEW
 * does not hide the "Student View" control.
 *
 * API must already have STUDENT_VIEW_ENABLED=true.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const port = process.env.E2E_SV_PORT || '3010';
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${port}`;

const env = {
  ...process.env,
  E2E_STUDENT_VIEW: '1',
  VITE_STUDENT_VIEW: 'true',
  E2E_BASE_URL: baseURL,
  // Force Playwright webServer to bind this URL/port (config reads E2E_BASE_URL).
};

const args = [
  'playwright',
  'test',
  '-c',
  'e2e/playwright.config.ts',
  '--project=chromium',
  '--workers=1',
  'e2e/specs/student-view-live.spec.ts',
  ...process.argv.slice(2),
];

const result = spawnSync('npx', args, {
  cwd: path.join(__dirname, '..'),
  env,
  stdio: 'inherit',
  shell: true,
});

process.exit(result.status == null ? 1 : result.status);
