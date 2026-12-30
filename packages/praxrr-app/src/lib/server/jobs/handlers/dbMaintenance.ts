import { dbMaintenanceSettingsQueries } from '#db/queries/dbMaintenanceSettings.ts';
import { logger } from '#logger/logger.ts';
import type { DbVacuumOutcome } from '#shared/maintenance/types.ts';
import { runDbMaintenance } from '../logic/dbMaintenance.ts';
import { jobQueueRegistry } from '../queueRegistry.ts';
import type { JobHandler } from '../queueTypes.ts';
import { calculateNextRunFromSchedule, DB_MAINTENANCE_SCHEDULE } from '../scheduleUtils.ts';

const VACUUM_SUMMARY: Record<DbVacuumOutcome, string> = {
  disabled: 'VACUUM off',
  not_needed: 'VACUUM not needed',
  completed: 'VACUUM completed',
};

/** Nightly app database maintenance. Only a scheduled run reschedules itself. */
const dbMaintenanceHandler: JobHandler = async (job) => {
  if (!dbMaintenanceSettingsQueries.get().enabled) {
    return { status: 'cancelled', decision: 'Database maintenance disabled' };
  }

  const nextRun = () => (job.source === 'schedule' ? calculateNextRunFromSchedule(DB_MAINTENANCE_SCHEDULE) : undefined);

  try {
    const result = await runDbMaintenance();
    const output =
      `Pruned ${result.historyRowsDeleted} op history row(s), ${result.opsDeleted} inactive op(s), ` +
      `and ${result.parserCacheRowsDeleted ?? 0} parser cache row(s); ` +
      (result.vacuum ? VACUUM_SUMMARY[result.vacuum] : 'VACUUM skipped');
    return { status: 'success', output, rescheduleAt: nextRun() };
  } catch (error) {
    await logger.error('Database maintenance failed', {
      source: 'DbMaintenanceJob',
      meta: { jobId: job.id, error },
    });
    return { status: 'failure', failureCode: 'database', rescheduleAt: nextRun() };
  }
};

jobQueueRegistry.register('db.maintenance', dbMaintenanceHandler);
