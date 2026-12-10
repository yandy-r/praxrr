import type { CriterionResult, HealthArrType, HealthBand } from '#shared/health/index.ts';

/** Light latest-snapshot projection per instance (no criteria/profile blobs). */
export interface ConfigHealthLatestSnapshot {
  arrInstanceId: number;
  overallScore: number;
  band: HealthBand;
  generatedAt: string;
}

/** A light per-profile score carried in a snapshot (the full breakdown is recomputed live). */
export interface SnapshotProfileScore {
  name: string;
  score: number;
  band: HealthBand;
}

/** Snapshot subset used by historical analysis; names/creation metadata never enter trend queries. */
export interface ConfigHealthTrendSnapshotDetail {
  id: number;
  arrInstanceId: number | null;
  arrType: HealthArrType;
  engineVersion: string;
  overallScore: number;
  band: HealthBand;
  criteriaScores: CriterionResult[];
  profileScores: SnapshotProfileScore[];
  generatedAt: string;
  criteriaScoresValid: boolean;
  profileScoresValid: boolean;
  criteriaScoresBytes: number;
  profileScoresBytes: number;
}

/** Resource ceilings applied before trend evidence is decoded or returned. */
export interface ConfigHealthTrendEvidenceBudget {
  maxBytesPerRow: number;
  maxTotalBytes: number;
  maxCriteriaPerRow: number;
  maxProfilesPerRow: number;
}

/**
 * A request may return many compact points, but one row cannot monopolize memory and the complete
 * exact selection cannot make the server parse more than 16 MiB of stored JSON. Nested caps are
 * deliberately above the current five-criterion engine and normal profile counts, leaving room for
 * compatible historical engines while rejecting corrupt or hostile stored evidence.
 */
export const CONFIG_HEALTH_TREND_EVIDENCE_BUDGET: ConfigHealthTrendEvidenceBudget = {
  maxBytesPerRow: 256 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxCriteriaPerRow: 64,
  maxProfilesPerRow: 1_000,
};

/** Storage-level budget failure translated by the health service into a typed HTTP 422. */
export class ConfigHealthTrendEvidenceLimitError extends Error {
  constructor() {
    super('Stored Config Health trend evidence exceeds the safe request budget');
    this.name = 'ConfigHealthTrendEvidenceLimitError';
  }
}

/** Inclusive canonical UTC bounds and the exact maximum rows the caller wants fetched. */
export interface ConfigHealthTrendSearchOptions {
  from?: string;
  to?: string;
  limit: number;
  evidenceBudget?: ConfigHealthTrendEvidenceBudget;
}

/** Exact maximum distinct historical profile names the caller wants returned. */
export interface ConfigHealthTrendProfileNameOptions {
  limit: number;
  snapshotLimit: number;
  evidenceBudget?: ConfigHealthTrendEvidenceBudget;
}

export interface ConfigHealthTrendEvidenceSummaryRow {
  row_count: number;
  max_row_bytes: number;
  total_bytes: number;
}

export interface ConfigHealthTrendSnapshotRow {
  id: number;
  arr_instance_id: number | null;
  arr_type: string;
  engine_version: string;
  overall_score: number;
  band: string;
  criteria_scores: string;
  profile_scores: string;
  generated_at: string;
  criteria_scores_bytes: number;
  profile_scores_bytes: number;
}

export interface ConfigHealthDegradationSnapshotRow {
  id: number;
  arr_instance_id: number | null;
  instance_name: string;
  arr_type: string;
  engine_version: string;
  overall_score: number;
  band: string;
  criteria_scores: string;
  generated_at: string;
}

/** Persisted subset required by Config Health degradation assessment. */
export interface ConfigHealthDegradationSnapshotDetail {
  id: number;
  arrInstanceId: number | null;
  instanceName: string;
  arrType: HealthArrType;
  engineVersion: string;
  overallScore: number;
  band: HealthBand;
  criteriaScores: CriterionResult[];
  generatedAt: string;
}
