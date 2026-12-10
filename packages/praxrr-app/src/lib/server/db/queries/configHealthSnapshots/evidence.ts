import type { CriterionResult, HealthArrType, HealthBand } from '#shared/health/index.ts';
import { db } from '../../db.ts';
import {
  ConfigHealthTrendEvidenceLimitError,
  type ConfigHealthDegradationSnapshotDetail,
  type ConfigHealthDegradationSnapshotRow,
  type ConfigHealthTrendEvidenceBudget,
  type ConfigHealthTrendEvidenceSummaryRow,
  type ConfigHealthTrendSearchOptions,
  type ConfigHealthTrendSnapshotDetail,
  type ConfigHealthTrendSnapshotRow,
  type SnapshotProfileScore,
} from './types.ts';

export function parseJsonArray<T>(raw: string): T[] {
  return parseJsonArrayEvidence<T>(raw).values;
}

export function parseJsonArrayEvidence<T>(
  raw: string,
  maxItems = Number.POSITIVE_INFINITY
): { values: T[]; valid: boolean } {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > maxItems) throw new ConfigHealthTrendEvidenceLimitError();
    return Array.isArray(parsed) ? { values: parsed as T[], valid: true } : { values: [], valid: false };
  } catch (error) {
    if (error instanceof ConfigHealthTrendEvidenceLimitError) throw error;
    return { values: [], valid: false };
  }
}

export function rowToTrendDetail(
  row: ConfigHealthTrendSnapshotRow,
  budget: ConfigHealthTrendEvidenceBudget
): ConfigHealthTrendSnapshotDetail {
  const criteriaScores = parseJsonArrayEvidence<CriterionResult>(row.criteria_scores, budget.maxCriteriaPerRow);
  const profileScores = parseJsonArrayEvidence<SnapshotProfileScore>(row.profile_scores, budget.maxProfilesPerRow);

  return {
    id: row.id,
    arrInstanceId: row.arr_instance_id,
    arrType: row.arr_type as HealthArrType,
    engineVersion: row.engine_version,
    overallScore: row.overall_score,
    band: row.band as HealthBand,
    criteriaScores: criteriaScores.values,
    profileScores: profileScores.values,
    criteriaScoresValid: criteriaScores.valid,
    profileScoresValid: profileScores.valid,
    criteriaScoresBytes: row.criteria_scores_bytes,
    profileScoresBytes: row.profile_scores_bytes,
    generatedAt: row.generated_at,
  };
}

export function validateEvidenceBudget(budget: ConfigHealthTrendEvidenceBudget): void {
  for (const value of Object.values(budget)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError('Config Health trend evidence budgets must be positive safe integers');
    }
  }
}

export function assertRowsWithinEvidenceBudget(
  rows: readonly ConfigHealthTrendSnapshotRow[],
  budget: ConfigHealthTrendEvidenceBudget
): void {
  let totalBytes = 0;
  for (const row of rows) {
    const rowBytes = row.criteria_scores_bytes + row.profile_scores_bytes;
    if (!Number.isSafeInteger(rowBytes) || rowBytes > budget.maxBytesPerRow) {
      throw new ConfigHealthTrendEvidenceLimitError();
    }
    totalBytes += rowBytes;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > budget.maxTotalBytes) {
      throw new ConfigHealthTrendEvidenceLimitError();
    }
  }
}

/**
 * Check byte ceilings using scalar lengths before the raw JSON columns are selected into JavaScript.
 * The predicate fragments are fixed here; only bound values are passed as SQL parameters.
 */
export function assertTrendSelectionWithinEvidenceBudget(
  instanceId: number,
  options: ConfigHealthTrendSearchOptions,
  budget: ConfigHealthTrendEvidenceBudget
): void {
  const predicates = ['arr_instance_id = ?'];
  const parameters: Array<string | number> = [instanceId];
  if (options.from !== undefined) {
    predicates.push('generated_at >= ?');
    parameters.push(options.from);
  }
  if (options.to !== undefined) {
    predicates.push('generated_at <= ?');
    parameters.push(options.to);
  }

  const summary = db.queryFirst<ConfigHealthTrendEvidenceSummaryRow>(
    `SELECT COUNT(*) AS row_count,
			        COALESCE(MAX(row_bytes), 0) AS max_row_bytes,
			        COALESCE(SUM(row_bytes), 0) AS total_bytes
			 FROM (
			   SELECT length(CAST(criteria_scores AS BLOB)) +
			          length(CAST(profile_scores AS BLOB)) AS row_bytes
			   FROM config_health_snapshots
			   WHERE ${predicates.join(' AND ')}
			   ORDER BY generated_at ASC, id ASC
			   LIMIT ?
			 )`,
    ...parameters,
    options.limit
  );
  if (
    !summary ||
    !Number.isSafeInteger(summary.row_count) ||
    !Number.isSafeInteger(summary.max_row_bytes) ||
    !Number.isSafeInteger(summary.total_bytes) ||
    summary.max_row_bytes > budget.maxBytesPerRow ||
    summary.total_bytes > budget.maxTotalBytes
  ) {
    throw new ConfigHealthTrendEvidenceLimitError();
  }
}

export function rowToDegradationDetail(row: ConfigHealthDegradationSnapshotRow): ConfigHealthDegradationSnapshotDetail {
  return {
    id: row.id,
    arrInstanceId: row.arr_instance_id,
    instanceName: row.instance_name,
    arrType: row.arr_type as HealthArrType,
    engineVersion: row.engine_version,
    overallScore: row.overall_score,
    band: row.band as HealthBand,
    criteriaScores: parseJsonArray<CriterionResult>(row.criteria_scores),
    generatedAt: row.generated_at,
  };
}
