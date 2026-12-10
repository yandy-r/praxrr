/**
 * Snapshot, comparison, and dependency helpers for custom format conditions
 */

import type { ConditionData } from '#shared/pcd/display.ts';

export function baseSnapshot(condition: ConditionData): Record<string, unknown> {
  return {
    type: condition.type,
    arrType: normalizeArrType(condition),
    negate: condition.negate,
    required: condition.required,
  };
}

export function normalizeArrType(condition: ConditionData): string {
  return condition.arrType || 'all';
}

/**
 * Get condition values for comparison
 */
export function getConditionValues(condition: ConditionData): unknown {
  return {
    patterns: condition.patterns,
    languages: condition.languages,
    sources: condition.sources,
    resolutions: condition.resolutions,
    qualityModifiers: condition.qualityModifiers,
    releaseTypes: condition.releaseTypes,
    indexerFlags: condition.indexerFlags,
    size: condition.size,
    years: condition.years,
  };
}

export function getRegexDependencies(condition: ConditionData): string[] {
  return (condition.patterns ?? []).map((pattern) => pattern.name.trim()).filter(Boolean);
}

export function getConditionFingerprint(condition: ConditionData): string {
  return JSON.stringify({
    base: baseSnapshot(condition),
    values: getConditionValues(condition),
  });
}
