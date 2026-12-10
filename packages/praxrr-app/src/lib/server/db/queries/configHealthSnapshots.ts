import type { HealthBand, HealthReport } from '#shared/health/index.ts';
import { db } from '../db.ts';
import { rowToDegradationDetail } from './configHealthSnapshots/evidence.ts';
import { configHealthSnapshotTrendQueries } from './configHealthSnapshots/trendQueries.ts';
import type {
  ConfigHealthDegradationSnapshotDetail,
  ConfigHealthDegradationSnapshotRow,
  ConfigHealthLatestSnapshot,
  SnapshotProfileScore,
} from './configHealthSnapshots/types.ts';

export {
  CONFIG_HEALTH_TREND_EVIDENCE_BUDGET,
  ConfigHealthTrendEvidenceLimitError,
} from './configHealthSnapshots/types.ts';
export type {
  ConfigHealthTrendEvidenceBudget,
  ConfigHealthTrendProfileNameOptions,
  ConfigHealthTrendSearchOptions,
  ConfigHealthTrendSnapshotDetail,
} from './configHealthSnapshots/types.ts';

/**
 * All queries for config_health_snapshots (append-only trend history).
 */
export const configHealthSnapshotsQueries = {
  /**
   * Append one snapshot from a computed report. Returns the new row id.
   *
   * Deliberately a bare `db.execute` (no `db.transaction`): a single INSERT is statement-atomic,
   * and the snapshot sweep runs under `runPool` where a nested bare `BEGIN` is not
   * re-entrancy-safe (see the drift persist rationale).
   */
  insert(report: HealthReport): number {
    const profileScores: SnapshotProfileScore[] = report.profiles.map((p) => ({
      name: p.name,
      score: p.score,
      band: p.band,
    }));
    db.execute(
      `INSERT INTO config_health_snapshots (
				arr_instance_id, instance_name, arr_type, engine_version,
				overall_score, band, criteria_scores, profile_scores, generated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      report.instanceId,
      report.instanceName,
      report.arrType,
      report.engineVersion,
      report.overall.score,
      report.overall.band,
      JSON.stringify(report.overall.criteria),
      JSON.stringify(profileScores),
      report.generatedAt
    );
    const row = db.queryFirst<{ id: number }>('SELECT last_insert_rowid() AS id');
    return row?.id ?? 0;
  },

  /**
   * Latest stored snapshot per live instance (score/band only; the JSON blobs are not read).
   * Deleted instances (NULL `arr_instance_id`) are excluded. Cheap enough for the home dashboard.
   */
  getLatestPerInstance(): ConfigHealthLatestSnapshot[] {
    const rows = db.query<{ arr_instance_id: number; overall_score: number; band: string; generated_at: string }>(
      `SELECT arr_instance_id, overall_score, band, generated_at FROM config_health_snapshots
			 WHERE id IN (
				SELECT MAX(id) FROM config_health_snapshots
				WHERE arr_instance_id IS NOT NULL GROUP BY arr_instance_id
			 )`
    );
    return rows.map((row) => ({
      arrInstanceId: row.arr_instance_id,
      overallScore: row.overall_score,
      band: row.band as HealthBand,
      generatedAt: row.generated_at,
    }));
  },

  /**
   * Immediately preceding persisted snapshot for one instance, based on append order.
   *
   * The current snapshot id is part of the boundary so an overlapping later insert cannot change
   * which persisted row preceded the caller's snapshot.
   */
  getPrevious(instanceId: number, currentSnapshotId: number): ConfigHealthDegradationSnapshotDetail | undefined {
    const row = db.queryFirst<ConfigHealthDegradationSnapshotRow>(
      `SELECT id, arr_instance_id, instance_name, arr_type, engine_version,
					overall_score, band, criteria_scores, generated_at
			 FROM config_health_snapshots
			 WHERE arr_instance_id = ? AND id < ?
			 ORDER BY id DESC
			 LIMIT 1`,
      instanceId,
      currentSnapshotId
    );
    return row ? rowToDegradationDetail(row) : undefined;
  },

  ...configHealthSnapshotTrendQueries,

  /** Delete snapshots older than `days`. Returns rows deleted. */
  pruneOlderThan(days: number): number {
    return db.execute(
      `DELETE FROM config_health_snapshots WHERE datetime(generated_at) < datetime('now', '-' || ? || ' days')`,
      days
    );
  },

  /**
   * Keep only the newest `max` snapshots overall; delete the rest. `max <= 0` disables the cap
   * (age-only retention) and is a no-op. Returns rows deleted.
   */
  pruneBeyondMaxEntries(max: number): number {
    if (max <= 0) {
      return 0;
    }
    return db.execute(
      `DELETE FROM config_health_snapshots
			 WHERE id NOT IN (SELECT id FROM config_health_snapshots ORDER BY datetime(generated_at) DESC, id DESC LIMIT ?)`,
      max
    );
  },
};
