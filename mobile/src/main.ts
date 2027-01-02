import './app.css';
import { restoreSession } from './session';
import { installBrowserStandIns } from './browserStandIns';
import { showApp, startShell } from './shell';

async function start() {
  await restoreSession();
  installBrowserStandIns();
  await startShell();
  // From here on this is the website.
  await import('../../frontend/src/main');
  showApp();
  // Test builds only, see ci/tour.ts.
  if (import.meta.env.VITE_APP_TOUR) void (await import('../ci/tour')).tour();
}

void start();
