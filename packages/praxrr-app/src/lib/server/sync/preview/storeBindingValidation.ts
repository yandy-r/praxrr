/**
 * Review-binding validation helpers for the sync preview store.
 */

import { canonicalizeReviewValue, SYNC_PREVIEW_REVIEW_BINDING_VERSION } from './reviewBinding.ts';
import type {
  SyncPreviewArrType,
  SyncPreviewResult,
  SyncPreviewReviewBinding,
  SyncPreviewSection,
  SyncPreviewSectionEvidenceHash,
} from './types.ts';

const REVIEW_SECTIONS: readonly SyncPreviewSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
  'metadataProfiles',
];
const REVIEW_ARR_TYPES: readonly SyncPreviewArrType[] = ['radarr', 'sonarr', 'lidarr'];
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isReviewSection(value: unknown): value is SyncPreviewSection {
  return typeof value === 'string' && REVIEW_SECTIONS.includes(value as SyncPreviewSection);
}

function isReviewArrType(value: unknown): value is SyncPreviewArrType {
  return typeof value === 'string' && REVIEW_ARR_TYPES.includes(value as SyncPreviewArrType);
}

function supportsSection(arrType: SyncPreviewArrType, section: SyncPreviewSection): boolean {
  return section !== 'metadataProfiles' || arrType === 'lidarr';
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function cloneCanonicalObject(value: unknown): Readonly<Record<string, unknown>> | null {
  try {
    const canonical = canonicalizeReviewValue(value);
    const cloned = JSON.parse(canonical) as unknown;
    return isPlainObject(cloned) ? deepFreeze(cloned) : null;
  } catch {
    return null;
  }
}

function cloneEvidenceHash(value: unknown, section: SyncPreviewSection): SyncPreviewSectionEvidenceHash | null {
  if (!isPlainObject(value) || value.section !== section) {
    return null;
  }
  if (
    typeof value.pcdHash !== 'string' ||
    !SHA256_HEX_PATTERN.test(value.pcdHash) ||
    typeof value.arrHash !== 'string' ||
    !SHA256_HEX_PATTERN.test(value.arrHash) ||
    typeof value.planHash !== 'string' ||
    !SHA256_HEX_PATTERN.test(value.planHash)
  ) {
    return null;
  }
  return Object.freeze({
    section,
    pcdHash: value.pcdHash,
    arrHash: value.arrHash,
    planHash: value.planHash,
  });
}

export function eligibleSections(snapshot: SyncPreviewResult): readonly SyncPreviewSection[] {
  return snapshot.sectionOutcomes
    .filter((outcome) => outcome.failure === null && !outcome.skipped)
    .map((outcome) => outcome.section);
}

export function cloneAndValidateBinding(value: unknown, snapshot: SyncPreviewResult): SyncPreviewReviewBinding | null {
  if (!isPlainObject(value) || value.version !== SYNC_PREVIEW_REVIEW_BINDING_VERSION) {
    return null;
  }
  if (
    !Number.isSafeInteger(value.instanceId) ||
    Number(value.instanceId) <= 0 ||
    !isReviewArrType(value.arrType) ||
    value.instanceId !== snapshot.instanceId ||
    value.arrType !== snapshot.arrType ||
    !Array.isArray(value.sections) ||
    typeof value.targetHash !== 'string' ||
    !SHA256_HEX_PATTERN.test(value.targetHash) ||
    !isPlainObject(value.sectionConfigs) ||
    !isPlainObject(value.evidence)
  ) {
    return null;
  }

  const sections = value.sections as unknown[];
  const successfulSections = eligibleSections(snapshot);
  if (
    sections.length === 0 ||
    sections.length !== successfulSections.length ||
    sections.some(
      (section, index) =>
        !isReviewSection(section) ||
        !supportsSection(value.arrType as SyncPreviewArrType, section) ||
        section !== successfulSections[index] ||
        sections.indexOf(section) !== index
    )
  ) {
    return null;
  }

  const sectionSet = new Set(sections as SyncPreviewSection[]);
  const configKeys = Object.keys(value.sectionConfigs);
  if (configKeys.some((key) => !isReviewSection(key) || !sectionSet.has(key))) {
    return null;
  }
  const sectionConfigs = cloneCanonicalObject(value.sectionConfigs);
  if (!sectionConfigs) {
    return null;
  }

  const evidenceKeys = Object.keys(value.evidence);
  if (
    evidenceKeys.length !== sections.length ||
    evidenceKeys.some((key) => !sectionSet.has(key as SyncPreviewSection))
  ) {
    return null;
  }
  const evidence: Partial<Record<SyncPreviewSection, SyncPreviewSectionEvidenceHash>> = {};
  for (const section of sections as SyncPreviewSection[]) {
    const cloned = cloneEvidenceHash(value.evidence[section], section);
    if (!cloned) {
      return null;
    }
    evidence[section] = cloned;
  }

  return Object.freeze({
    version: SYNC_PREVIEW_REVIEW_BINDING_VERSION,
    instanceId: snapshot.instanceId,
    arrType: snapshot.arrType,
    targetHash: value.targetHash,
    sections: Object.freeze([...(sections as SyncPreviewSection[])]),
    sectionConfigs: sectionConfigs as Readonly<Partial<Record<SyncPreviewSection, unknown>>>,
    evidence: Object.freeze(evidence),
  });
}

export function isBindingValidForSnapshot(binding: SyncPreviewReviewBinding, snapshot: SyncPreviewResult): boolean {
  return cloneAndValidateBinding(binding, snapshot) !== null;
}

export function isExactReviewedSubset(
  selectedSections: readonly SyncPreviewSection[],
  binding: SyncPreviewReviewBinding,
  snapshot: SyncPreviewResult
): boolean {
  if (
    !Array.isArray(selectedSections) ||
    selectedSections.length === 0 ||
    selectedSections.length > binding.sections.length
  ) {
    return false;
  }

  const eligible = new Set(eligibleSections(snapshot));
  const seen = new Set<SyncPreviewSection>();
  let previousBindingIndex = -1;
  for (const section of selectedSections) {
    const bindingIndex = binding.sections.indexOf(section);
    if (
      !isReviewSection(section) ||
      seen.has(section) ||
      !eligible.has(section) ||
      bindingIndex <= previousBindingIndex ||
      !binding.evidence[section]
    ) {
      return false;
    }
    seen.add(section);
    previousBindingIndex = bindingIndex;
  }
  return true;
}
