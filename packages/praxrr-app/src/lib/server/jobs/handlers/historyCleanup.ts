import { jobQueueRegistry } from '../queueRegistry.ts';
import type { JobHandler } from '../queueTypes.ts';
import { config } from '#config';
import { jobRunHistoryQueries } from '#db/queries/jobRunHistory.ts';
import { notificationHistoryQueries } from '#db/queries/notificationHistory.ts';
import { renameRunsQueries } from '#db/queries/renameRuns.ts';
import { startupPullQueries } from '#db/queries/startupPull.ts';
import { upgradeRunsQueries } from '#db/queries/upgradeRuns.ts';
import type { HistoryRetentionPolicy } from '#utils/config/historyRetention.ts';
import { calculateNextRunFromSchedule } from '../scheduleUtils.ts';
import { logger } from '#logger/logger.ts';

interface PrunableHistory {
  pruneOlderThan(days: number): number;
  pruneBeyondMaxEntries(max: number): number;
}

/** Prune one table by age first, then cap it; returns rows deleted and a summary segment. */
function prune(
  label: string,
  queries: PrunableHistory,
  policy: HistoryRetentionPolicy
): { deleted: number; summary: string } {
  const byAge = queries.pruneOlderThan(policy.days);
  const byCount = queries.pruneBeyondMaxEntries(policy.maxEntries);
  return { deleted: byAge + byCount, summary: `${byAge} (age) + ${byCount} (cap) ${label} row(s)` };
}

/**
 * History retention handler. Prunes `job_run_history` and `notification_history`, plus the
 * per-run detail tables `upgrade_runs`, `rename_runs` and `startup_pull_runs`, by age first and
 * then by row cap, using the limits in `config.historyRetention`. The run detail tables share the
 * job run limits. Mirrors `syncHistoryCleanup`: `rescheduleAt` (only when scheduled) makes it recur
 * daily; a manual "Run now" must not self-perpetuate.
 */
const historyCleanupHandler: JobHandler = async (job) => {
  const { jobRuns, notifications } = config.historyRetention;
  const nextRun = calculateNextRunFromSchedule('daily');
  const rescheduleAt = job.source === 'schedule' ? nextRun : undefined;

  try {
    const results = [
      prune('job run history', jobRunHistoryQueries, jobRuns),
      prune('notification history', notificationHistoryQueries, notifications),
      prune('upgrade run', upgradeRunsQueries, jobRuns),
      prune('rename run', renameRunsQueries, jobRuns),
      prune('startup pull run', startupPullQueries, jobRuns),
    ];
    const total = results.reduce((sum, result) => sum + result.deleted, 0);

    if (total === 0) {
      return { status: 'skipped', decision: 'No history rows to prune', rescheduleAt };
    }

    const output = `Pruned ${results.map((result) => result.summary).join('; ')}`;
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
