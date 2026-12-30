import { db } from '../db.ts';
import { pruneRunsBeyondMaxEntries, pruneRunsOlderThan, type RunRetentionTarget } from './runRetention.ts';
import type { UpgradeJobLog, UpgradeSelectionItem } from '#lib/server/upgrades/types.ts';

const UPGRADE_RUNS_RETENTION: RunRetentionTarget = { table: 'upgrade_runs', keepLatestPer: 'instance_id' };

/**
 * Database row type for upgrade_runs table
 */
interface UpgradeRunRow {
  id: string;
  instance_id: number;
  started_at: string;
  completed_at: string;
  status: string;
  dry_run: number;
  schedule: number;
  filter_mode: string;
  filter_name: string;
  filter_id: string;
  library_total: number;
  library_cached: number;
  library_fetch_ms: number;
  matched_count: number;
  after_cooldown: number;
  dry_run_excluded: number;
  selection_method: string;
  selection_requested: number;
  selected_count: number;
  searches_triggered: number;
  successful: number;
  failed: number;
  items: string;
  errors: string;
  created_at: string;
}

/**
 * Convert database row to UpgradeJobLog format
 * This maintains backwards compatibility with existing UI components
 */
function rowToLog(row: UpgradeRunRow): UpgradeJobLog {
  return {
    id: row.id,
    configId: 0, // Not stored, not needed for display
    instanceId: row.instance_id,
    instanceName: '', // Not stored, can be joined if needed
    startedAt: row.started_at,
    completedAt: row.completed_at,
    status: row.status as 'success' | 'partial' | 'failed' | 'skipped',

    config: {
      schedule: row.schedule,
      filterMode: row.filter_mode,
      selectedFilter: row.filter_name,
      dryRun: row.dry_run === 1,
    },

    library: {
      totalItems: row.library_total,
      fetchDurationMs: row.library_fetch_ms,
    },

    filter: {
      id: row.filter_id,
      name: row.filter_name,
      rules: { type: 'group', match: 'all', children: [] }, // Not stored, too complex
      matchedCount: row.matched_count,
      afterCooldown: row.after_cooldown,
      dryRunExcluded: row.dry_run_excluded,
    },

    selection: {
      method: row.selection_method,
      requestedCount: row.selection_requested,
      actualCount: row.selected_count,
      items: JSON.parse(row.items) as UpgradeSelectionItem[],
    },

    results: {
      searchesTriggered: row.searches_triggered,
      successful: row.successful,
      failed: row.failed,
      errors: JSON.parse(row.errors) as string[],
    },
  };
}

/**
 * All queries for upgrade_runs table
 */
export const upgradeRunsQueries = {
  /**
   * Insert a new upgrade run
   */
  insert(log: UpgradeJobLog): void {
    db.execute(
      `INSERT INTO upgrade_runs (
				id, instance_id, started_at, completed_at, status, dry_run,
				schedule, filter_mode, filter_name, filter_id,
				library_total, library_cached, library_fetch_ms,
				matched_count, after_cooldown, cooldown_hours, dry_run_excluded,
				selection_method, selection_requested, selected_count,
				searches_triggered, successful, failed,
				items, errors
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      log.id,
      log.instanceId,
      log.startedAt,
      log.completedAt,
      log.status,
      log.config.dryRun ? 1 : 0,
      log.config.schedule,
      log.config.filterMode,
      log.config.selectedFilter,
      log.filter.id,
      log.library.totalItems,
      0, // library_cached deprecated: there is no library cache, kept for backwards compatibility
      log.library.fetchDurationMs,
      log.filter.matchedCount,
      log.filter.afterCooldown,
      0, // cooldown_hours deprecated, kept for backwards compatibility
      log.filter.dryRunExcluded,
      log.selection.method,
      log.selection.requestedCount,
      log.selection.actualCount,
      log.results.searchesTriggered,
      log.results.successful,
      log.results.failed,
      JSON.stringify(log.selection.items),
      JSON.stringify(log.results.errors)
    );
  },

  /**
   * Get all upgrade runs for an instance, newest first
   */
  getByInstanceId(instanceId: number, limit = 100): UpgradeJobLog[] {
    const rows = db.query<UpgradeRunRow>(
      `SELECT * FROM upgrade_runs
			WHERE instance_id = ?
			ORDER BY started_at DESC
			LIMIT ?`,
      instanceId,
      limit
    );
    return rows.map(rowToLog);
  },

  /**
   * Get a single upgrade run by ID
   */
  getById(id: string): UpgradeJobLog | undefined {
    const row = db.queryFirst<UpgradeRunRow>('SELECT * FROM upgrade_runs WHERE id = ?', id);
    return row ? rowToLog(row) : undefined;
  },

  /** Delete runs older than `days` days for `history.cleanup` (the newest run of each instance is kept). Returns rows deleted. */
  pruneOlderThan(days: number): number {
    return pruneRunsOlderThan(UPGRADE_RUNS_RETENTION, days);
  },

  /** Keep only the newest `max` runs for `history.cleanup` (the newest run of each instance is kept). Returns rows deleted. */
  pruneBeyondMaxEntries(max: number): number {
    return pruneRunsBeyondMaxEntries(UPGRADE_RUNS_RETENTION, max);
  },
};
