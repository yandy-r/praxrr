/**
 * Pure Config Health snapshot validation, scoring-basis comparison, and contributor selection.
 */

import { CRITERION_IDS, type CriterionId, type HealthArrType } from '#shared/health/types.ts';
import {
  ARR_TYPES,
  HEALTH_DEGRADATION_MAX_CONTRIBUTORS,
  MEASURABLE_BANDS,
  type HealthDegradationIncomparableReason,
  type HealthDegradationSnapshot,
  type HealthDegradedCriterionContext,
  type MeasurableHealthBand,
  type ValidCriterion,
  type ValidSnapshot,
} from './degradationTypes.ts';

function isFiniteIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isArrType(value: unknown): value is HealthArrType {
  return typeof value === 'string' && (ARR_TYPES as readonly string[]).includes(value);
}

function isMeasurableBand(value: unknown): value is MeasurableHealthBand {
  return typeof value === 'string' && (MEASURABLE_BANDS as readonly string[]).includes(value);
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value));
}

function validateCriteria(value: unknown): readonly ValidCriterion[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;

  const seen = new Set<CriterionId>();
  const criteria: ValidCriterion[] = [];
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') return undefined;
    const criterion = candidate as Record<string, unknown>;
    if (typeof criterion.id !== 'string' || !(CRITERION_IDS as readonly string[]).includes(criterion.id)) {
      return undefined;
    }
    const id = criterion.id as CriterionId;
    if (seen.has(id)) return undefined;
    seen.add(id);

    if (typeof criterion.label !== 'string') return undefined;
    if (criterion.score !== null && !isFiniteIntegerInRange(criterion.score, 0, 100)) return undefined;
    if (typeof criterion.weight !== 'number' || !Number.isFinite(criterion.weight) || criterion.weight < 0) {
      return undefined;
    }
    if (!isFiniteIntegerInRange(criterion.contribution, 0, 100)) {
      return undefined;
    }
    if (!Array.isArray(criterion.detail) || !criterion.detail.every((line) => typeof line === 'string'))
      return undefined;
    if (
      !Array.isArray(criterion.suggestions) ||
      !criterion.suggestions.every(
        (suggestion) =>
          suggestion !== null &&
          typeof suggestion === 'object' &&
          typeof (suggestion as Record<string, unknown>).headline === 'string'
      )
    ) {
      return undefined;
    }

    criteria.push(candidate as ValidCriterion);
  }

  if (!criteria.some((criterion) => criterion.score !== null)) return undefined;
  return criteria;
}

export function validateSnapshot(
  snapshot: HealthDegradationSnapshot
): ValidSnapshot | HealthDegradationIncomparableReason {
  if (
    !isFiniteIntegerInRange(snapshot.id, 1, Number.MAX_SAFE_INTEGER) ||
    !isFiniteIntegerInRange(snapshot.arrInstanceId, 1, Number.MAX_SAFE_INTEGER)
  ) {
    return 'invalid-identity';
  }
  if (!isArrType(snapshot.arrType)) return 'different-arr-type';
  if (typeof snapshot.engineVersion !== 'string' || snapshot.engineVersion.trim().length === 0) {
    return 'invalid-engine-version';
  }
  if (!isMeasurableBand(snapshot.band)) return 'unknown-or-invalid-band';
  if (!isFiniteIntegerInRange(snapshot.overallScore, 0, 100)) {
    return 'invalid-score';
  }
  if (typeof snapshot.instanceName !== 'string' || !isIsoTimestamp(snapshot.generatedAt)) {
    return 'invalid-snapshot-metadata';
  }
  const criteria = validateCriteria(snapshot.criteriaScores);
  if (!criteria) return 'invalid-criteria';
  return { ...snapshot, criteriaScores: criteria } as ValidSnapshot;
}

function criterionMap(criteria: readonly ValidCriterion[]): ReadonlyMap<CriterionId, ValidCriterion> {
  return new Map(criteria.map((criterion) => [criterion.id, criterion]));
}

export function hasSameScoringBasis(previous: ValidSnapshot, current: ValidSnapshot): boolean {
  const previousById = criterionMap(previous.criteriaScores);
  const currentById = criterionMap(current.criteriaScores);
  if (previousById.size !== currentById.size) return false;

  for (const id of CRITERION_IDS) {
    const before = previousById.get(id);
    const after = currentById.get(id);
    if (Boolean(before) !== Boolean(after)) return false;
    if (!before || !after) continue;
    if (before.weight !== after.weight) return false;
    if ((before.score === null) !== (after.score === null)) return false;
  }
  return true;
}

function criterionOrder(id: CriterionId): number {
  return CRITERION_IDS.indexOf(id);
}

function firstSuggestion(criterion: ValidCriterion): string | null {
  const headline = criterion.suggestions[0]?.headline;
  return typeof headline === 'string' && headline.length > 0 ? headline : null;
}

export function selectContributorContext(
  previous: ValidSnapshot,
  current: ValidSnapshot
): readonly HealthDegradedCriterionContext[] {
  const previousById = criterionMap(previous.criteriaScores);
  const declined = current.criteriaScores
    .flatMap((after): HealthDegradedCriterionContext[] => {
      const before = previousById.get(after.id);
      if (
        before?.score === null ||
        before?.score === undefined ||
        after.score === null ||
        after.score >= before.score
      ) {
        return [];
      }
      return [
        {
          id: after.id,
          label: after.label,
          previousScore: before.score,
          currentScore: after.score,
          scoreDrop: before.score - after.score,
          contributionDrop: before.contribution - after.contribution,
          kind: 'contributor',
          suggestion: firstSuggestion(after),
        },
      ];
    })
    .sort(
      (left, right) =>
        (right.scoreDrop ?? 0) - (left.scoreDrop ?? 0) ||
        (right.contributionDrop ?? 0) - (left.contributionDrop ?? 0) ||
        criterionOrder(left.id) - criterionOrder(right.id)
    );

  if (declined.length > 0) {
    return declined.slice(0, HEALTH_DEGRADATION_MAX_CONTRIBUTORS);
  }

  const measurable = current.criteriaScores
    .filter((criterion): criterion is ValidCriterion & { readonly score: number } => criterion.score !== null)
    .sort(
      (left, right) =>
        left.score - right.score ||
        left.contribution - right.contribution ||
        criterionOrder(left.id) - criterionOrder(right.id)
    );
  const fallback = measurable.find((criterion) => firstSuggestion(criterion) !== null) ?? measurable[0];
  if (!fallback) return [];
  const before = previousById.get(fallback.id);
  return [
    {
      id: fallback.id,
      label: fallback.label,
      previousScore: before?.score ?? null,
      currentScore: fallback.score,
      scoreDrop: null,
      contributionDrop: null,
      kind: 'current-context',
      suggestion: firstSuggestion(fallback),
    },
  ];
}

export function canonicalCriteria(snapshot: ValidSnapshot): readonly (readonly [CriterionId, number | null])[] {
  const byId = criterionMap(snapshot.criteriaScores);
  return CRITERION_IDS.flatMap((id) => {
    const criterion = byId.get(id);
    return criterion ? ([[criterion.id, criterion.score]] as const) : [];
  });
}
