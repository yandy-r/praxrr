import { jobQueueRegistry } from '../queueRegistry.ts';
import type { JobHandler } from '../queueTypes.ts';
import { config } from '#config';
import { jobRunHistoryQueries } from '#db/queries/jobRunHistory.ts';
import { notificationHistoryQueries } from '#db/queries/notificationHistory.ts';
import { calculateNextRunFromSchedule } from '../scheduleUtils.ts';
import { logger } from '#logger/logger.ts';

/**
 * Job run and notification history retention handler. Prunes `job_run_history` and
 * `notification_history` by age first, then caps the remaining rows, using the limits in
 * `config.historyRetention`. Mirrors `syncHistoryCleanup`: `rescheduleAt` (only when scheduled)
 * makes it recur daily; a manual "Run now" must not self-perpetuate.
 */
const historyCleanupHandler: JobHandler = async (job) => {
  const { jobRuns, notifications } = config.historyRetention;
  const nextRun = calculateNextRunFromSchedule('daily');
  const rescheduleAt = job.source === 'schedule' ? nextRun : undefined;

  try {
    const jobRunsByAge = jobRunHistoryQueries.pruneOlderThan(jobRuns.days);
    const jobRunsByCount = jobRunHistoryQueries.pruneBeyondMaxEntries(jobRuns.maxEntries);
    const notificationsByAge = notificationHistoryQueries.pruneOlderThan(notifications.days);
    const notificationsByCount = notificationHistoryQueries.pruneBeyondMaxEntries(notifications.maxEntries);
    const total = jobRunsByAge + jobRunsByCount + notificationsByAge + notificationsByCount;

    if (total === 0) {
      return { status: 'skipped', decision: 'No job run or notification history rows to prune', rescheduleAt };
    }

    const output =
      `Pruned ${jobRunsByAge} (age) + ${jobRunsByCount} (cap) job run history row(s); ` +
      `${notificationsByAge} (age) + ${notificationsByCount} (cap) notification history row(s)`;
    return { status: 'success', output, rescheduleAt };
  } catch (error) {
    await logger.error('History cleanup failed', {
      source: 'HistoryCleanupJob',
      meta: { jobId: job.id, error },
    });
    return { status: 'failure', failureCode: 'database', rescheduleAt };
  }
};

jobQueueRegistry.register('history.cleanup', historyCleanupHandler);
