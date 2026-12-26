import { db } from '../db.ts';
import type { FilterBackoffState, FilterConfig, FilterMode, UpgradeConfig } from '#shared/upgrades/filters.ts';
import { backoffMatchSignature } from '#shared/upgrades/backoff.ts';

/**
 * Database row type for upgrade_configs table
 */
interface UpgradeConfigRow {
  id: number;
  arr_instance_id: number;
  enabled: number;
  dry_run: number;
  schedule: number;
  filter_mode: string;
  filters: string;
  current_filter_index: number;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Input for creating/updating an upgrade config
 */
interface UpgradeConfigInput {
  enabled?: boolean;
  dryRun?: boolean;
  schedule?: number;
  filterMode?: FilterMode;
  filters?: FilterConfig[];
  currentFilterIndex?: number;
}

/**
 * Convert database row to UpgradeConfig
 */
function rowToConfig(row: UpgradeConfigRow): UpgradeConfig {
  return {
    id: row.id,
    arrInstanceId: row.arr_instance_id,
    enabled: row.enabled === 1,
    dryRun: row.dry_run === 1,
    schedule: row.schedule,
    filterMode: row.filter_mode as FilterMode,
    filters: JSON.parse(row.filters) as FilterConfig[],
    currentFilterIndex: row.current_filter_index,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * All queries for upgrade_configs table
 */
export const upgradeConfigsQueries = {
  /**
   * Get upgrade config by arr instance ID
   */
  getByArrInstanceId(arrInstanceId: number): UpgradeConfig | undefined {
    const row = db.queryFirst<UpgradeConfigRow>(
      'SELECT * FROM upgrade_configs WHERE arr_instance_id = ?',
      arrInstanceId
    );
    return row ? rowToConfig(row) : undefined;
  },

  /**
   * Get all upgrade configs
   */
  getAll(): UpgradeConfig[] {
    const rows = db.query<UpgradeConfigRow>('SELECT * FROM upgrade_configs');
    return rows.map(rowToConfig);
  },

  /**
   * Get all enabled upgrade configs
   */
  getEnabled(): UpgradeConfig[] {
    const rows = db.query<UpgradeConfigRow>('SELECT * FROM upgrade_configs WHERE enabled = 1');
    return rows.map(rowToConfig);
  },

  /**
   * Create or update an upgrade config for an arr instance
   * Uses upsert pattern since there's one config per instance
   */
  upsert(arrInstanceId: number, input: UpgradeConfigInput): UpgradeConfig {
    const existing = this.getByArrInstanceId(arrInstanceId);

    if (existing) {
      this.update(arrInstanceId, input);
      return this.getByArrInstanceId(arrInstanceId)!;
    }

    const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : 0;
    const dryRun = input.dryRun !== undefined ? (input.dryRun ? 1 : 0) : 0;
    const schedule = input.schedule ?? 360;
    const filterMode = input.filterMode ?? 'round_robin';
    const filters = JSON.stringify(input.filters ?? []);
    const currentFilterIndex = input.currentFilterIndex ?? 0;

    db.execute(
      `INSERT INTO upgrade_configs
			(arr_instance_id, enabled, dry_run, schedule, filter_mode, filters, current_filter_index)
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
      arrInstanceId,
      enabled,
      dryRun,
      schedule,
      filterMode,
      filters,
      currentFilterIndex
    );

    return this.getByArrInstanceId(arrInstanceId)!;
  },

  /**
   * Update an upgrade config
   */
  update(arrInstanceId: number, input: UpgradeConfigInput): boolean {
    const updates: string[] = [];
    const params: (string | number)[] = [];

    if (input.enabled !== undefined) {
      updates.push('enabled = ?');
      params.push(input.enabled ? 1 : 0);
    }
    if (input.dryRun !== undefined) {
      updates.push('dry_run = ?');
      params.push(input.dryRun ? 1 : 0);
    }
    if (input.schedule !== undefined) {
      updates.push('schedule = ?');
      params.push(input.schedule);
    }
    if (input.filterMode !== undefined) {
      updates.push('filter_mode = ?');
      params.push(input.filterMode);
    }
    if (input.filters !== undefined) {
      updates.push('filters = ?');
      params.push(JSON.stringify(input.filters));
    }
    if (input.currentFilterIndex !== undefined) {
      updates.push('current_filter_index = ?');
      params.push(input.currentFilterIndex);
    }

    if (updates.length === 0) {
      return false;
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(arrInstanceId);

    const affected = db.execute(
      `UPDATE upgrade_configs SET ${updates.join(', ')} WHERE arr_instance_id = ?`,
      ...params
    );

    return affected > 0;
  },

  /**
   * Delete an upgrade config
   */
  delete(arrInstanceId: number): boolean {
    const affected = db.execute('DELETE FROM upgrade_configs WHERE arr_instance_id = ?', arrInstanceId);
    return affected > 0;
  },

  /**
   * Move the current filter index past the filter that ran (for round-robin mode).
   * Wraps around to 0 when reaching the end. If that filter was deleted or
   * disabled during the run, steps on from the stored index instead.
   */
  advanceFilterIndex(arrInstanceId: number, ranFilterId: string): number {
    const config = this.getByArrInstanceId(arrInstanceId);
    if (!config) return 0;

    const enabledFilters = config.filters.filter((f) => f.enabled);
    if (enabledFilters.length === 0) return 0;

    const ranIndex = enabledFilters.findIndex((f) => f.id === ranFilterId);
    const nextIndex = ((ranIndex === -1 ? config.currentFilterIndex : ranIndex) + 1) % enabledFilters.length;

    db.execute(
      'UPDATE upgrade_configs SET current_filter_index = ?, updated_at = CURRENT_TIMESTAMP WHERE arr_instance_id = ?',
      nextIndex,
      arrInstanceId
    );

    return nextIndex;
  },

  /**
   * Persist one filter's adaptive backoff state without touching the others.
   * No-op when the filter was deleted, or its matching or backoff settings were edited
   * (signature differs from `expectedSignature`), since the run started. Also a
   * no-op when Dry Run or the stored state differ from `startedFrom`, what the run
   * began with: a reset during the run (backoff switched off and on, or Dry Run
   * switched) must not be undone by that run's result.
   */
  updateFilterBackoff(
    arrInstanceId: number,
    filterId: string,
    expectedSignature: string,
    backoff: FilterBackoffState,
    startedFrom?: { dryRun: boolean; backoff: FilterBackoffState | undefined }
  ): boolean {
    const config = this.getByArrInstanceId(arrInstanceId);
    if (!config) return false;
    if (startedFrom && config.dryRun !== startedFrom.dryRun) return false;

    const expectedState = JSON.stringify(startedFrom?.backoff);
    let found = false;
    const filters = config.filters.map((f) => {
      if (f.id !== filterId || backoffMatchSignature(f) !== expectedSignature) return f;
      if (JSON.stringify(f.backoff) !== expectedState) return f;
      found = true;
      return { ...f, backoff };
    });
    if (!found) return false;

    db.execute(
      'UPDATE upgrade_configs SET filters = ? WHERE arr_instance_id = ?',
      JSON.stringify(filters),
      arrInstanceId
    );
    return true;
  },

  /**
   * Update last_run_at to current timestamp
   */
  updateLastRun(arrInstanceId: number): void {
    db.execute(
      'UPDATE upgrade_configs SET last_run_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE arr_instance_id = ?',
      arrInstanceId
    );
  },
};
