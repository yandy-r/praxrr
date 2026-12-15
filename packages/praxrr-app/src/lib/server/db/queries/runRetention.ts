import { db } from '../db.ts';

/**
 * Age and row-cap pruning shared by the per-run history tables (`upgrade_runs`, `rename_runs`,
 * `startup_pull_runs`), driven by the daily `history.cleanup` job.
 *
 * The newest run of each `keepLatestPer` group (or the newest run overall when it is `null`) is
 * never pruned, so a status view that shows "last run" keeps something to show however old it is.
 * Table and column names come from the fixed {@link RunRetentionTarget} constants in the query
 * modules, never from user input.
 */
export interface RunRetentionTarget {
  readonly table: 'upgrade_runs' | 'rename_runs' | 'startup_pull_runs';
  /** Column whose newest run per value is always kept; `null` keeps only the newest run overall. */
  readonly keepLatestPer: 'instance_id' | null;
}

function latestRunIdsSql({ table, keepLatestPer }: RunRetentionTarget): string {
  const partition = keepLatestPer ? `PARTITION BY ${keepLatestPer} ` : '';
  return `SELECT id FROM (
			SELECT id, ROW_NUMBER() OVER (${partition}ORDER BY started_at DESC, rowid DESC) AS rn FROM ${table}
		) WHERE rn = 1`;
}

/** Delete runs started more than `days` days ago. `days <= 0` disables age pruning. Returns rows deleted. */
export function pruneRunsOlderThan(target: RunRetentionTarget, days: number): number {
  if (days <= 0) {
    return 0;
  }
  return db.execute(
    `DELETE FROM ${target.table}
		WHERE datetime(started_at) < datetime('now', '-' || ? || ' days')
		AND id NOT IN (${latestRunIdsSql(target)})`,
    days
  );
}

/** Keep only the newest `max` runs. `max <= 0` disables the cap. Returns rows deleted. */
export function pruneRunsBeyondMaxEntries(target: RunRetentionTarget, max: number): number {
  if (max <= 0) {
    return 0;
  }
  return db.execute(
    `DELETE FROM ${target.table}
		WHERE id NOT IN (SELECT id FROM ${target.table} ORDER BY started_at DESC, rowid DESC LIMIT ?)
		AND id NOT IN (${latestRunIdsSql(target)})`,
    max
  );
}
