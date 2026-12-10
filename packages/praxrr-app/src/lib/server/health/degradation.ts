/**
 * Pure Config Health degradation policy and notification projection.
 *
 * This module deliberately performs no database, clock, logging, or network I/O. Callers pass two
 * adjacent persisted snapshots; the result is a complete, validated event or a fail-closed outcome.
 */

import { sha256Hex } from '#pcd/snapshots/fingerprint.ts';
import {
  BAND_RANK,
  EVENT_TYPE,
  HEALTH_DEGRADATION_MIN_SCORE_DROP,
  SIGNATURE_VERSION,
  type HealthDegradationAssessment,
  type HealthDegradationSnapshot,
} from './degradationTypes.ts';
import {
  canonicalCriteria,
  hasSameScoringBasis,
  selectContributorContext,
  validateSnapshot,
} from './degradationSnapshots.ts';

export {
  HEALTH_DEGRADATION_EMBED_FIELD_NAME_LIMIT,
  HEALTH_DEGRADATION_EMBED_FIELD_VALUE_LIMIT,
  HEALTH_DEGRADATION_EMBED_MAX_FIELDS,
  HEALTH_DEGRADATION_EMBED_TEXT_BUDGET,
  HEALTH_DEGRADATION_EMBED_TITLE_LIMIT,
  HEALTH_DEGRADATION_MAX_CONTRIBUTORS,
  HEALTH_DEGRADATION_MIN_SCORE_DROP,
} from './degradationTypes.ts';
export type {
  HealthDegradationAssessment,
  HealthDegradationCriterionSnapshot,
  HealthDegradationIncomparableReason,
  HealthDegradationSnapshot,
  HealthDegradedCriterionContext,
  HealthDegradedEvent,
  HealthDegradedNotificationProjection,
  MeasurableHealthBand,
} from './degradationTypes.ts';
export { buildHealthDegradedNotification } from './degradationNotification.ts';

/** Build the exact versioned current-state signature used by the durable claim. */
export async function buildHealthDegradationSignature(snapshot: HealthDegradationSnapshot): Promise<string> {
  const valid = validateSnapshot(snapshot);
  if (typeof valid === 'string') {
    throw new TypeError(`Cannot sign invalid health snapshot: ${valid}`);
  }
  const canonical = JSON.stringify([
    SIGNATURE_VERSION,
    valid.arrInstanceId,
    valid.engineVersion,
    valid.band,
    valid.overallScore,
    canonicalCriteria(valid),
  ]);
  return sha256Hex(canonical);
}

/** Compare one adjacent persisted pair. Invalid or ambiguous evidence always fails closed. */
export async function assessHealthDegradation(
  previous: HealthDegradationSnapshot | undefined,
  current: HealthDegradationSnapshot
): Promise<HealthDegradationAssessment> {
  if (!previous) return { kind: 'incomparable', reason: 'no-baseline' };

  const validPrevious = validateSnapshot(previous);
  if (typeof validPrevious === 'string') {
    return { kind: 'incomparable', reason: validPrevious };
  }
  const validCurrent = validateSnapshot(current);
  if (typeof validCurrent === 'string') {
    return { kind: 'incomparable', reason: validCurrent };
  }

  if (validPrevious.arrInstanceId !== validCurrent.arrInstanceId) {
    return { kind: 'incomparable', reason: 'different-instance' };
  }
  if (validPrevious.arrType !== validCurrent.arrType) {
    return { kind: 'incomparable', reason: 'different-arr-type' };
  }
  if (validPrevious.engineVersion !== validCurrent.engineVersion) {
    return { kind: 'incomparable', reason: 'different-engine-version' };
  }
  if (!hasSameScoringBasis(validPrevious, validCurrent)) {
    return { kind: 'incomparable', reason: 'changed-scoring-basis' };
  }

  const previousRank = BAND_RANK[validPrevious.band];
  const currentRank = BAND_RANK[validCurrent.band];
  const pointDrop = validPrevious.overallScore - validCurrent.overallScore;
  const pointGain = -pointDrop;

  const worseBand = currentRank > previousRank;
  const sameBandDegradation = currentRank === previousRank && pointDrop >= HEALTH_DEGRADATION_MIN_SCORE_DROP;
  if (worseBand || sameBandDegradation) {
    const signature = await buildHealthDegradationSignature(validCurrent);
    return {
      kind: 'degradation',
      event: {
        type: EVENT_TYPE,
        signature,
        instanceId: validCurrent.arrInstanceId,
        instanceName: validCurrent.instanceName,
        arrType: validCurrent.arrType,
        engineVersion: validCurrent.engineVersion,
        previousSnapshotId: validPrevious.id,
        currentSnapshotId: validCurrent.id,
        previousScore: validPrevious.overallScore,
        currentScore: validCurrent.overallScore,
        previousBand: validPrevious.band,
        currentBand: validCurrent.band,
        pointDrop,
        kind: worseBand ? 'band' : 'score',
        contributors: selectContributorContext(validPrevious, validCurrent),
        generatedAt: validCurrent.generatedAt,
        detailsPath: `/config-health/${validCurrent.arrInstanceId}`,
      },
    };
  }

  const betterBand = currentRank < previousRank;
  const sameBandRecovery = currentRank === previousRank && pointGain >= HEALTH_DEGRADATION_MIN_SCORE_DROP;
  if (betterBand || sameBandRecovery) return { kind: 'recovery', pointGain };
  return { kind: 'quiet' };
}
