/**
 * Config Health degradation policy constants and types.
 */

import { type CriterionId, type HealthArrType, type HealthBand } from '#shared/health/types.ts';
import { type DiscordEmbed } from '../notifications/notifiers/discord/embed.ts';

export const HEALTH_DEGRADATION_MIN_SCORE_DROP = 5;

export const HEALTH_DEGRADATION_EMBED_TITLE_LIMIT = 256;
export const HEALTH_DEGRADATION_EMBED_FIELD_NAME_LIMIT = 256;
export const HEALTH_DEGRADATION_EMBED_FIELD_VALUE_LIMIT = 1_024;
export const HEALTH_DEGRADATION_EMBED_MAX_FIELDS = 25;
export const HEALTH_DEGRADATION_MAX_CONTRIBUTORS = 3;
export const HEALTH_DEGRADATION_EMBED_TEXT_BUDGET = 5_500;

export const EVENT_TYPE = 'health.degraded' as const;
export const SIGNATURE_VERSION = 'health-degraded:v1' as const;
export const ELLIPSIS = '…';
export const MEASURABLE_BANDS = ['healthy', 'attention', 'needs-review'] as const;
export const ARR_TYPES = ['radarr', 'sonarr', 'lidarr'] as const;
export const BAND_RANK: Readonly<Record<MeasurableHealthBand, number>> = {
  healthy: 0,
  attention: 1,
  'needs-review': 2,
};

export type MeasurableHealthBand = Exclude<HealthBand, 'unknown'>;

/** The persisted subset consumed by the pure policy. */
export interface HealthDegradationCriterionSnapshot {
  readonly id: string;
  readonly label: string;
  readonly score: number | null;
  readonly weight: number;
  readonly contribution: number;
  readonly detail: readonly string[];
  readonly suggestions: readonly { readonly headline: string }[];
}

/** Structurally compatible with ConfigHealthSnapshotDetail without importing the DB layer. */
export interface HealthDegradationSnapshot {
  readonly id: number;
  readonly arrInstanceId: number | null;
  readonly instanceName: string;
  readonly arrType: string;
  readonly engineVersion: string;
  readonly overallScore: number;
  readonly band: string;
  readonly criteriaScores: readonly HealthDegradationCriterionSnapshot[];
  readonly generatedAt: string;
}

export interface HealthDegradedCriterionContext {
  readonly id: CriterionId;
  readonly label: string;
  readonly previousScore: number | null;
  readonly currentScore: number;
  /** Positive when this criterion declined; null for current-context fallback evidence. */
  readonly scoreDrop: number | null;
  readonly contributionDrop: number | null;
  readonly kind: 'contributor' | 'current-context';
  readonly suggestion: string | null;
}

export interface HealthDegradedEvent {
  readonly type: typeof EVENT_TYPE;
  readonly signature: string;
  readonly instanceId: number;
  readonly instanceName: string;
  readonly arrType: HealthArrType;
  readonly engineVersion: string;
  readonly previousSnapshotId: number;
  readonly currentSnapshotId: number;
  readonly previousScore: number;
  readonly currentScore: number;
  readonly previousBand: MeasurableHealthBand;
  readonly currentBand: MeasurableHealthBand;
  /** Previous minus current. A band transition remains authoritative if inconsistent legacy data makes this negative. */
  readonly pointDrop: number;
  readonly kind: 'band' | 'score';
  readonly contributors: readonly HealthDegradedCriterionContext[];
  readonly generatedAt: string;
  readonly detailsPath: string;
}

export type HealthDegradationIncomparableReason =
  | 'no-baseline'
  | 'invalid-identity'
  | 'different-instance'
  | 'different-arr-type'
  | 'invalid-engine-version'
  | 'different-engine-version'
  | 'unknown-or-invalid-band'
  | 'invalid-score'
  | 'invalid-criteria'
  | 'changed-scoring-basis'
  | 'invalid-snapshot-metadata';

export type HealthDegradationAssessment =
  | {
      readonly kind: 'incomparable';
      readonly reason: HealthDegradationIncomparableReason;
    }
  | { readonly kind: 'quiet' }
  | { readonly kind: 'recovery'; readonly pointGain: number }
  | { readonly kind: 'degradation'; readonly event: HealthDegradedEvent };

export interface HealthDegradedNotificationProjection {
  readonly title: string;
  readonly message: string;
  readonly embed: DiscordEmbed;
}

export interface ValidCriterion extends HealthDegradationCriterionSnapshot {
  readonly id: CriterionId;
}

export interface ValidSnapshot extends HealthDegradationSnapshot {
  readonly arrInstanceId: number;
  readonly arrType: HealthArrType;
  readonly band: MeasurableHealthBand;
  readonly criteriaScores: readonly ValidCriterion[];
}
