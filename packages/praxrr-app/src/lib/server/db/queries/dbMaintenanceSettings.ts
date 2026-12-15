import { db } from '../db.ts';
import type { DbMaintenanceRunResult } from '#shared/maintenance/types.ts';

interface DbMaintenanceSettingsRow {
  enabled: number;
  retention_days: number;
  vacuum_enabled: number;
  last_run_result: string | null;
}

export interface DbMaintenanceSettings {
  enabled: boolean;
  retentionDays: number;
  vacuumEnabled: boolean;
  lastRun: DbMaintenanceRunResult | null;
}

export interface UpdateDbMaintenanceSettingsInput {
  enabled: boolean;
  retentionDays: number;
  vacuumEnabled: boolean;
}

function parseRunResult(raw: string | null): DbMaintenanceRunResult | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DbMaintenanceRunResult;
  } catch {
    return null;
  }
}

/** Queries for db_maintenance_settings (singleton, id = 1, seeded by its migration). */
export const dbMaintenanceSettingsQueries = {
  get(): DbMaintenanceSettings {
    const row = db.queryFirst<DbMaintenanceSettingsRow>('SELECT * FROM db_maintenance_settings WHERE id = 1');
    if (!row) {
      throw new Error('db_maintenance_settings singleton row is missing');
    }
    return {
      enabled: row.enabled === 1,
      retentionDays: row.retention_days,
      vacuumEnabled: row.vacuum_enabled === 1,
      lastRun: parseRunResult(row.last_run_result),
    };
  },

  update(input: UpdateDbMaintenanceSettingsInput): boolean {
    const affected = db.execute(
      `UPDATE db_maintenance_settings
			 SET enabled = ?, retention_days = ?, vacuum_enabled = ?, updated_at = CURRENT_TIMESTAMP
			 WHERE id = 1`,
      input.enabled ? 1 : 0,
      input.retentionDays,
      input.vacuumEnabled ? 1 : 0
    );
    return affected > 0;
  },

  recordRun(result: DbMaintenanceRunResult): void {
    db.execute('UPDATE db_maintenance_settings SET last_run_result = ? WHERE id = 1', JSON.stringify(result));
  },
};
