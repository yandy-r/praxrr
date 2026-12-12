import type { Migration } from '../migrations.ts';

/**
 * Migration 20261213: Create job_system_lease table.
 *
 * A single-row lease naming the process that runs the job system (dispatcher plus startup
 * recovery of `running` jobs and `in_progress` Arr sync claims). Startup recovery cannot tell a
 * claim left by a crash from one a live process still holds, so a process recovers and starts
 * jobs only while it holds this lease. The owner refreshes `heartbeat_at` while it runs; a lease
 * whose heartbeat is older than the TTL belongs to a dead process and may be taken over.
 *
 * Purely additive. Times are epoch milliseconds.
 */
export const migration: Migration = {
  version: 20261213,
  name: 'Create job_system_lease table',

  up: `
		CREATE TABLE IF NOT EXISTS job_system_lease (
			id           INTEGER PRIMARY KEY CHECK (id = 1),
			owner_id     TEXT NOT NULL,
			acquired_at  INTEGER NOT NULL,
			heartbeat_at INTEGER NOT NULL
		);
	`,

  down: `DROP TABLE IF EXISTS job_system_lease;`,
};
