import type { Migration } from '../migrations.ts';

/**
 * Migration 20261230: Drop the legacy `jobs` and `job_runs` tables.
 *
 * Migration 004 created `jobs` and `job_runs` (and migration 035 added the `'skipped'` status to
 * `job_runs`). Migration 049 replaced the old job system with `job_queue` and `job_run_history`;
 * nothing outside historical migrations reads or writes `jobs` or `job_runs`.
 *
 * `job_runs` is dropped before `jobs` because `job_runs.job_id` references `jobs(id)`.
 *
 * `down` recreates empty `jobs` and `job_runs` tables with their post-035 schema and indexes.
 * Rows dropped by `up` cannot be restored.
 */
export const migration: Migration = {
  version: 20261230,
  name: 'Drop legacy jobs and job_runs tables',

  up: `
		DROP INDEX IF EXISTS idx_job_runs_status;
		DROP INDEX IF EXISTS idx_job_runs_started_at;
		DROP INDEX IF EXISTS idx_job_runs_job_id;
		DROP INDEX IF EXISTS idx_jobs_next_run;
		DROP INDEX IF EXISTS idx_jobs_enabled;
		DROP TABLE IF EXISTS job_runs;
		DROP TABLE IF EXISTS jobs;
	`,

  down: `
		CREATE TABLE IF NOT EXISTS jobs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE,
			description TEXT,
			schedule TEXT NOT NULL,
			enabled INTEGER NOT NULL DEFAULT 1,
			last_run_at DATETIME,
			next_run_at DATETIME,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);

		CREATE TABLE IF NOT EXISTS job_runs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			job_id INTEGER NOT NULL,
			status TEXT NOT NULL CHECK (status IN ('success', 'failure', 'skipped')),
			started_at DATETIME NOT NULL,
			finished_at DATETIME NOT NULL,
			duration_ms INTEGER NOT NULL,
			error TEXT,
			output TEXT,
			FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
		);

		CREATE INDEX IF NOT EXISTS idx_jobs_enabled ON jobs(enabled);
		CREATE INDEX IF NOT EXISTS idx_jobs_next_run ON jobs(next_run_at);
		CREATE INDEX IF NOT EXISTS idx_job_runs_job_id ON job_runs(job_id);
		CREATE INDEX IF NOT EXISTS idx_job_runs_started_at ON job_runs(started_at);
		CREATE INDEX IF NOT EXISTS idx_job_runs_status ON job_runs(status);
	`,
};
