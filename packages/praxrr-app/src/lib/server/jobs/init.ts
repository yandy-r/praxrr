import { jobQueueQueries } from '#db/queries/jobQueue.ts';
import { jobSystemLeaseQueries } from '#db/queries/jobSystemLease.ts';
import { logger } from '#logger/logger.ts';
import { recoverInterruptedSyncs } from '#lib/server/sync/utils.ts';
import { jobDispatcher } from './dispatcher.ts';
import { scheduleAllJobs } from './schedule.ts';
import { createJobSystemRunner } from './systemLease.ts';

const SOURCE = 'JobQueue';

/** Recover interrupted work and start dispatching. Runs only while this process holds the lease. */
async function startJobSystem(): Promise<void> {
  const recovered = jobQueueQueries.recoverRunning();
  if (recovered > 0) {
    await logger.info(`Recovered ${recovered} running job(s)`, {
      source: SOURCE,
    });
  }

  // Before the dispatcher starts, so no sync in this process can hold a claim yet; the lease
  // guarantees no other live process does either.
  await recoverInterruptedSyncs();

  scheduleAllJobs();
  jobDispatcher.start();

  await logger.info('Job queue ready', { source: SOURCE });
}

const jobSystemRunner = createJobSystemRunner({
  lease: jobSystemLeaseQueries,
  start: startJobSystem,
  stop: () => jobDispatcher.stop(),
  // A follower's enqueue cannot wake this process's dispatcher; poll the queue each heartbeat.
  onHeartbeat: () => jobDispatcher.pollQueue(),
  log: {
    info: (message, meta) => logger.info(message, { source: SOURCE, meta }),
    warn: (message, meta) => logger.warn(message, { source: SOURCE, meta }),
    error: (message, meta) => logger.error(message, { source: SOURCE, meta }),
  },
});

// Only the lease holder dispatches: enqueue notifications and active drains check ownership too.
jobDispatcher.setDispatchGate(() => jobSystemRunner.isLeader());

let shutdownHookInstalled = false;

/**
 * Start the job system once per process. Recovery and dispatching run only while this process
 * holds the job system lease; otherwise it waits for the lease. Later calls do nothing.
 */
export async function initializeJobs(): Promise<void> {
  await logger.debug('Initializing job queue', { source: SOURCE });
  if (!shutdownHookInstalled) {
    shutdownHookInstalled = true;
    globalThis.addEventListener('unload', () => jobSystemRunner.shutdown(), { once: true });
  }
  await jobSystemRunner.initialize();
}

export {
  scheduleAllJobs,
  scheduleArrSyncForInstance,
  scheduleUpgradeForInstance,
  scheduleRenameForInstance,
  schedulePcdSyncForDatabase,
  scheduleBackupJobs,
  scheduleLogCleanup,
  scheduleDriftCheck,
  scheduleSyncHistoryCleanup,
  scheduleConfigHealthSnapshot,
  scheduleConfigHealthCleanup,
  scheduleHistoryCleanup,
  scheduleDbMaintenance,
} from './schedule.ts';
