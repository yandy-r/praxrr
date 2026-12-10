import type { HealthArrType } from '#shared/health/index.ts';
import { db } from '../../db.ts';
import {
  assertRowsWithinEvidenceBudget,
  assertTrendSelectionWithinEvidenceBudget,
  rowToTrendDetail,
  validateEvidenceBudget,
} from './evidence.ts';
import {
  CONFIG_HEALTH_TREND_EVIDENCE_BUDGET,
  ConfigHealthTrendEvidenceLimitError,
  type ConfigHealthTrendProfileNameOptions,
  type ConfigHealthTrendSearchOptions,
  type ConfigHealthTrendSnapshotDetail,
  type ConfigHealthTrendSnapshotRow,
} from './types.ts';

/** Trend-history read queries for config_health_snapshots. */
export const configHealthSnapshotTrendQueries = {
  /**
   * Evidence-aware trend rows for one instance in canonical chronological order.
   *
   * Bounds are inclusive canonical ISO timestamps supplied by the shared filter parser. The SQL
   * variants are fixed and parameterized so optional bounds never require interpolating values or
   * wrapping the indexed `generated_at` column in a conversion function.
   */
  searchTrend(instanceId: number, options: ConfigHealthTrendSearchOptions): ConfigHealthTrendSnapshotDetail[] {
    if (!Number.isSafeInteger(options.limit) || options.limit <= 0) {
      throw new RangeError('Config Health trend limit must be a positive safe integer');
    }
    const evidenceBudget = options.evidenceBudget ?? CONFIG_HEALTH_TREND_EVIDENCE_BUDGET;
    validateEvidenceBudget(evidenceBudget);
    assertTrendSelectionWithinEvidenceBudget(instanceId, options, evidenceBudget);

    let rows: ConfigHealthTrendSnapshotRow[];
    if (options.from !== undefined && options.to !== undefined) {
      rows = db.query<ConfigHealthTrendSnapshotRow>(
        `SELECT id, arr_instance_id, arr_type, engine_version, overall_score, band,
				        criteria_scores, profile_scores, generated_at,
				        length(CAST(criteria_scores AS BLOB)) AS criteria_scores_bytes,
				        length(CAST(profile_scores AS BLOB)) AS profile_scores_bytes
				 FROM config_health_snapshots
				 WHERE arr_instance_id = ? AND generated_at >= ? AND generated_at <= ?
			 ORDER BY generated_at ASC, id ASC
			 LIMIT ?`,
        instanceId,
        options.from,
        options.to,
        options.limit
      );
    } else if (options.from !== undefined) {
      rows = db.query<ConfigHealthTrendSnapshotRow>(
        `SELECT id, arr_instance_id, arr_type, engine_version, overall_score, band,
				        criteria_scores, profile_scores, generated_at,
				        length(CAST(criteria_scores AS BLOB)) AS criteria_scores_bytes,
				        length(CAST(profile_scores AS BLOB)) AS profile_scores_bytes
				 FROM config_health_snapshots
			 WHERE arr_instance_id = ? AND generated_at >= ?
			 ORDER BY generated_at ASC, id ASC
			 LIMIT ?`,
        instanceId,
        options.from,
        options.limit
      );
    } else if (options.to !== undefined) {
      rows = db.query<ConfigHealthTrendSnapshotRow>(
        `SELECT id, arr_instance_id, arr_type, engine_version, overall_score, band,
				        criteria_scores, profile_scores, generated_at,
				        length(CAST(criteria_scores AS BLOB)) AS criteria_scores_bytes,
				        length(CAST(profile_scores AS BLOB)) AS profile_scores_bytes
				 FROM config_health_snapshots
			 WHERE arr_instance_id = ? AND generated_at <= ?
			 ORDER BY generated_at ASC, id ASC
			 LIMIT ?`,
        instanceId,
        options.to,
        options.limit
      );
    } else {
      rows = db.query<ConfigHealthTrendSnapshotRow>(
        `SELECT id, arr_instance_id, arr_type, engine_version, overall_score, band,
				        criteria_scores, profile_scores, generated_at,
				        length(CAST(criteria_scores AS BLOB)) AS criteria_scores_bytes,
				        length(CAST(profile_scores AS BLOB)) AS profile_scores_bytes
				 FROM config_health_snapshots
			 WHERE arr_instance_id = ?
			 ORDER BY generated_at ASC, id ASC
			 LIMIT ?`,
        instanceId,
        options.limit
      );
    }

    // Validate the complete selected set before parsing any row, so callers receive all or a typed
    // failure and aggregate JSON work remains bounded even when every individual row is small.
    assertRowsWithinEvidenceBudget(rows, evidenceBudget);
    return rows.map((row) => rowToTrendDetail(row, evidenceBudget));
  },

  /** Whether retained history contains evidence for this instance under another Arr domain. */
  hasTrendArrTypeMismatch(instanceId: number, arrType: HealthArrType): boolean {
    return (
      db.queryFirst<{ present: number }>(
        `SELECT 1 AS present
				 FROM config_health_snapshots
				 WHERE arr_instance_id = ? AND arr_type <> ?
				 LIMIT 1`,
        instanceId,
        arrType
      ) !== undefined
    );
  },

  /** Deterministic bounded union of usable exact profile names across all retained history. */
  listTrendProfileNames(
    instanceId: number,
    arrType: HealthArrType,
    options: ConfigHealthTrendProfileNameOptions
  ): string[] {
    if (!Number.isSafeInteger(options.limit) || options.limit <= 0) {
      throw new RangeError('Config Health trend profile name limit must be a positive safe integer');
    }
    if (
      !Number.isSafeInteger(options.snapshotLimit) ||
      options.snapshotLimit <= 0 ||
      options.snapshotLimit >= Number.MAX_SAFE_INTEGER
    ) {
      throw new RangeError('Config Health trend profile snapshot limit must be a positive safe integer');
    }
    const evidenceBudget = options.evidenceBudget ?? CONFIG_HEALTH_TREND_EVIDENCE_BUDGET;
    validateEvidenceBudget(evidenceBudget);
    const rows = db.query<{ name: string | null; over_budget: number }>(
      `WITH evidence AS MATERIALIZED (
			   SELECT profile_scores,
			          length(CAST(profile_scores AS BLOB)) AS evidence_bytes
				   FROM config_health_snapshots
					   WHERE arr_instance_id = ?
					     AND arr_type = ?
					   ORDER BY generated_at ASC, id ASC
					   LIMIT ?
					 ), budget AS MATERIALIZED (
					   SELECT CASE
					     WHEN COUNT(*) > ? THEN 0
					     WHEN COALESCE(SUM(evidence_bytes), 0) > ? THEN 0
				     WHEN COALESCE(MAX(evidence_bytes), 0) > ? THEN 0
				     WHEN COALESCE(MAX(CASE
				       WHEN evidence_bytes <= ?
				        AND json_valid(profile_scores)
				        AND json_type(profile_scores) = 'array'
				       THEN json_array_length(profile_scores)
				       ELSE 0
				     END), 0) > ? THEN 0
				     ELSE 1
				   END AS within_budget
				   FROM evidence
				 ), usable_snapshots AS MATERIALIZED (
				   SELECT evidence.profile_scores
				   FROM evidence
				   JOIN budget ON budget.within_budget = 1
				     AND json_valid(profile_scores)
				     AND json_type(profile_scores) = 'array'
				     AND NOT EXISTS (
				       SELECT 1
				       FROM json_each(profile_scores) AS candidate
				       WHERE candidate.type <> 'object'
					          OR CASE WHEN candidate.type = 'object' THEN NOT (
					               json_type(candidate.value, '$.name') = 'text'
					               AND json_extract(candidate.value, '$.name') <> ''
					               AND json_type(candidate.value, '$.score') IN ('integer', 'real')
				               AND json_extract(candidate.value, '$.score') BETWEEN 0 AND 100
				               AND json_extract(candidate.value, '$.score') = CAST(json_extract(candidate.value, '$.score') AS INTEGER)
				               AND json_extract(candidate.value, '$.band') IN ('healthy', 'attention', 'needs-review', 'unknown')
				             ) ELSE 0 END
				     )
				 ), profile_names AS MATERIALIZED (
				   SELECT json_extract(profile.value, '$.name') AS name
				   FROM usable_snapshots
				   JOIN json_each(usable_snapshots.profile_scores) AS profile
				 ), names AS (
				   SELECT DISTINCT name
				   FROM profile_names
				   ORDER BY name COLLATE BINARY ASC
				   LIMIT ?
				 )
				 SELECT name, 0 AS over_budget FROM names
				 UNION ALL
				 SELECT NULL AS name, 1 AS over_budget FROM budget WHERE within_budget = 0
				 ORDER BY over_budget DESC, name COLLATE BINARY ASC`,
      instanceId,
      arrType,
      options.snapshotLimit + 1,
      options.snapshotLimit,
      evidenceBudget.maxTotalBytes,
      evidenceBudget.maxBytesPerRow,
      evidenceBudget.maxBytesPerRow,
      evidenceBudget.maxProfilesPerRow,
      options.limit
    );
    if (rows[0]?.over_budget === 1) throw new ConfigHealthTrendEvidenceLimitError();
    return rows.flatMap((row) => (row.name === null ? [] : [row.name]));
  },
};
