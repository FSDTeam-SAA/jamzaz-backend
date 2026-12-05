/**
 * Starts the automatic refresh inside the API process: every 10 minutes it
 * checks whether the last good refresh is older than REFRESH_INTERVAL_HOURS
 * (48 h) and, if so, runs a new one. The lock in runRefresh() stops two runs
 * at once, and a crashed run is cleared after REFRESH_STALE_MINUTES.
 *
 * Disable with REFRESH_SCHEDULER=false (e.g. when a cron job on the server runs
 * `npm run refresh` instead).
 */
import { REFRESH_INTERVAL_HOURS } from '../../config/constants.js';
import { RefreshRun } from '../../models/RefreshRun.js';
import { activeCategories, getLastFinishedRun, getRunningRun, runRefresh } from './refresh.service.js';

const CHECK_EVERY_MS = 10 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;
// After a failed run, wait this long before trying again (not every 10 minutes).
const RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;

export async function refreshIfDue() {
  if (await getRunningRun()) return null;
  // Nothing to fetch yet: do not fill the history with failed runs.
  if ((await activeCategories()).length === 0) return null;

  const lastAttempt = await RefreshRun.findOne().sort({ startedAt: -1 }).lean();
  if (lastAttempt?.status === 'failed' && Date.now() - new Date(lastAttempt.startedAt).getTime() < RETRY_AFTER_FAILURE_MS) {
    return null;
  }

  const last = await getLastFinishedRun();
  const dueAt = last ? new Date(last.startedAt).getTime() + REFRESH_INTERVAL_HOURS * 60 * 60 * 1000 : 0;
  if (Date.now() < dueAt) return null;
  return runRefresh({ trigger: 'schedule' });
}

export function startScheduler() {
  const tick = () =>
    refreshIfDue()
      .then((run) => {
        if (run) console.info(`[refresh] ${run.status} (${run.failures?.length ?? 0} errors)`);
      })
      .catch((error) => {
        if (error?.code !== 'REFRESH_RUNNING') console.error('[refresh] failed:', error?.message ?? error);
      });

  setTimeout(tick, FIRST_CHECK_MS).unref();
  setInterval(tick, CHECK_EVERY_MS).unref();
  console.info(`[refresh] scheduler on: every ${REFRESH_INTERVAL_HOURS} h`);
}
