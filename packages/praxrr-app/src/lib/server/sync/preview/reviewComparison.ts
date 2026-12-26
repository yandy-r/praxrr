/**
 * Comparison of stored reviewed sync preview bindings against freshly materialized evidence.
 * Split from reviewBinding.ts; reviewBinding.ts re-exports the public symbols.
 */

import type {
  ReviewedEvidenceComparison,
  SyncPreviewEvidenceClass,
  SyncPreviewReviewBinding,
  SyncPreviewSection,
  SyncPreviewSectionEvidenceHash,
} from './types.ts';
import { isPlainObject } from '#shared/utils/isRecord.ts';
import { canonicalizeReviewValue } from './reviewCanonical.ts';
import {
  isReviewArrType,
  isReviewSection,
  SHA256_HEX_PATTERN,
  SYNC_PREVIEW_REVIEW_BINDING_VERSION,
  validateSections,
} from './reviewScope.ts';

function isEvidenceHash(value: unknown, section: SyncPreviewSection): value is SyncPreviewSectionEvidenceHash {
  if (!isPlainObject(value) || value.section !== section) {
    return false;
  }
  return (
    typeof value.pcdHash === 'string' &&
    SHA256_HEX_PATTERN.test(value.pcdHash) &&
    typeof value.arrHash === 'string' &&
    SHA256_HEX_PATTERN.test(value.arrHash) &&
    typeof value.planHash === 'string' &&
    SHA256_HEX_PATTERN.test(value.planHash)
  );
}

function isValidBinding(value: unknown): value is SyncPreviewReviewBinding {
  if (!isPlainObject(value) || value.version !== SYNC_PREVIEW_REVIEW_BINDING_VERSION) {
    return false;
  }
  if (!Number.isSafeInteger(value.instanceId) || Number(value.instanceId) <= 0 || !isReviewArrType(value.arrType)) {
    return false;
  }
  if (typeof value.targetHash !== 'string' || !SHA256_HEX_PATTERN.test(value.targetHash)) {
    return false;
  }
  if (!Array.isArray(value.sections)) {
    return false;
  }

  try {
    validateSections(value.sections as SyncPreviewSection[], value.arrType);
  } catch {
    return false;
  }

  if (!isPlainObject(value.sectionConfigs) || !isPlainObject(value.evidence)) {
    return false;
  }

  const sectionConfigs = value.sectionConfigs;
  const evidence = value.evidence;
  const sectionSet = new Set(value.sections as SyncPreviewSection[]);
  const configKeys = Object.keys(sectionConfigs);
  if (configKeys.some((key) => !isReviewSection(key) || !sectionSet.has(key))) {
    return false;
  }
  try {
    canonicalizeReviewValue(sectionConfigs);
  } catch {
    return false;
  }

  const evidenceKeys = Object.keys(evidence);
  if (evidenceKeys.length !== sectionSet.size) {
    return false;
  }
  return evidenceKeys.every((key) => isReviewSection(key) && sectionSet.has(key) && isEvidenceHash(evidence[key], key));
}

function invalidated(
  reason: Exclude<ReviewedEvidenceComparison, { kind: 'match' }>['reason'],
  changedSections: readonly SyncPreviewSection[],
  changedEvidence: readonly SyncPreviewEvidenceClass[] = []
): ReviewedEvidenceComparison {
  return {
    kind: 'invalidated',
    reason,
    changedEvidence: Object.freeze([...changedEvidence]),
    changedSections: Object.freeze([...changedSections]),
  };
}

/**
 * Compare a freshly materialized exact subset with the stored reviewed binding.
 * Any malformed/unknown binding or unexplained plan-only change is unverifiable.
 */
export function compareReviewedEvidence(
  expected: unknown,
  actual: unknown,
  selectedSections: readonly SyncPreviewSection[]
): ReviewedEvidenceComparison {
  const safeSelected = selectedSections.filter(isReviewSection);
  let expectedBinding: SyncPreviewReviewBinding | null = null;
  let actualBinding: SyncPreviewReviewBinding | null = null;
  try {
    if (isValidBinding(expected) && isValidBinding(actual)) {
      expectedBinding = expected;
      actualBinding = actual;
    }
  } catch {
    expectedBinding = null;
    actualBinding = null;
  }
  if (!expectedBinding || !actualBinding) {
    return invalidated('unverifiable_review', safeSelected);
  }

  try {
    validateSections(selectedSections, expectedBinding.arrType);
  } catch {
    return invalidated('scope_drift', safeSelected);
  }

  if (
    expectedBinding.instanceId !== actualBinding.instanceId ||
    expectedBinding.arrType !== actualBinding.arrType ||
    expectedBinding.targetHash !== actualBinding.targetHash ||
    selectedSections.some((section) => !expectedBinding.sections.includes(section)) ||
    actualBinding.sections.length !== selectedSections.length ||
    actualBinding.sections.some((section, index) => section !== selectedSections[index])
  ) {
    return invalidated('scope_drift', selectedSections);
  }

  const pcdChangedSections: SyncPreviewSection[] = [];
  const arrChangedSections: SyncPreviewSection[] = [];
  const ambiguousPlanSections: SyncPreviewSection[] = [];

  for (const section of selectedSections) {
    const expectedHash = expectedBinding.evidence[section];
    const actualHash = actualBinding.evidence[section];
    if (!expectedHash || !actualHash) {
      return invalidated('unverifiable_review', selectedSections);
    }

    const pcdChanged = expectedHash.pcdHash !== actualHash.pcdHash;
    const arrChanged = expectedHash.arrHash !== actualHash.arrHash;
    const planChanged = expectedHash.planHash !== actualHash.planHash;
    if (pcdChanged) pcdChangedSections.push(section);
    if (arrChanged) arrChangedSections.push(section);
    if (planChanged && !pcdChanged && !arrChanged) {
      ambiguousPlanSections.push(section);
    }
  }

  if (ambiguousPlanSections.length > 0) {
    return invalidated('unverifiable_review', ambiguousPlanSections);
  }

  if (pcdChangedSections.length === 0 && arrChangedSections.length === 0) {
    return { kind: 'match' };
  }

  const changedSections = selectedSections.filter(
    (section) => pcdChangedSections.includes(section) || arrChangedSections.includes(section)
  );
  if (pcdChangedSections.length > 0 && arrChangedSections.length > 0) {
    return invalidated('pcd_and_arr_drift', changedSections, ['pcd', 'arr']);
  }
  if (pcdChangedSections.length > 0) {
    return invalidated('pcd_drift', changedSections, ['pcd']);
  }
  return invalidated('arr_drift', changedSections, ['arr']);
}
