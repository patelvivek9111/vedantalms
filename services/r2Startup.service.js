const r2 = require('../utils/r2');

/**
 * Runs the R2 check, and the Cloudinary copy when asked, inside the server itself, for hosts
 * without a shell. /health/ready shows the status, so it holds counts, reasons and
 * field names only; file names and ids go to the server log.
 */
const status = { check: null, copy: null };

function getR2Status() {
  return status.check ? status : null;
}

function countFailureReasons(failures) {
  const counts = {};
  for (const failure of failures) {
    const label = `${failure.category}: ${failure.publicReason}`;
    counts[label] = (counts[label] || 0) + 1;
  }
  return counts;
}

async function runCopy() {
  const {
    copyCloudinaryToR2,
    findRemainingCloudinaryLinks,
    DELETED_FILE_LABEL,
  } = require('./r2Migration.service');
  const summarize = (state, report) => ({
    state,
    found: report.found,
    copied: report.copied,
    failed: report.failures.length,
    previewsFailed: report.previewFailures.length,
  });
  status.copy = { state: 'running' };
  try {
    const report = await copyCloudinaryToR2({
      apply: true,
      onProgress: (progress) => {
        status.copy = summarize('running', progress);
      },
    });
    console.log('[r2] copy finished', JSON.stringify(report));
    const remaining = await findRemainingCloudinaryLinks();
    console.log('[r2] records that still point at Cloudinary', JSON.stringify(remaining));
    status.copy = {
      ...summarize('finished', report),
      // Links of deleted files are listed below but need no action.
      cloudinaryLinksLeft: Object.entries(remaining)
        .filter(([label]) => !label.endsWith(DELETED_FILE_LABEL))
        .reduce((sum, [, count]) => sum + count, 0),
      failureReasons: countFailureReasons(report.failures),
      linksLeftIn: remaining,
    };
  } catch (err) {
    console.error('[r2] copy stopped:', err.message);
    status.copy = { ...status.copy, state: 'stopped' };
  }
}

async function runR2StartupTasks() {
  if (!r2.isR2Configured()) return;
  status.check = 'running';
  try {
    await r2.verifyAccess();
    status.check = 'ok';
    console.log('[r2] check passed');
  } catch (err) {
    status.check = `failed: ${err.name || 'Error'}`;
    console.error('[r2] check failed:', err.message);
    return;
  }
  if (process.env.R2_COPY_ON_START === 'true') await runCopy();
}

module.exports = { runR2StartupTasks, getR2Status };
