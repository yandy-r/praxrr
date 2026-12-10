/**
 * Reviewed sync preview binding version and section/Arr-type scope validation.
 * Split from reviewBinding.ts; reviewBinding.ts re-exports the public symbols.
 */

import type { SyncPreviewArrType, SyncPreviewSection } from './types.ts';
import { fail } from './reviewCanonical.ts';

// Delete rows can now execute; bindings reviewed under the non-executable contract are invalid.
export const SYNC_PREVIEW_REVIEW_BINDING_VERSION = 2 as const;

export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const REVIEW_SECTIONS: readonly SyncPreviewSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
  'metadataProfiles',
];
const REVIEW_ARR_TYPES: readonly SyncPreviewArrType[] = ['radarr', 'sonarr', 'lidarr'];

export function isReviewSection(value: unknown): value is SyncPreviewSection {
  return typeof value === 'string' && REVIEW_SECTIONS.includes(value as SyncPreviewSection);
}

export function isReviewArrType(value: unknown): value is SyncPreviewArrType {
  return typeof value === 'string' && REVIEW_ARR_TYPES.includes(value as SyncPreviewArrType);
}

function supportsSection(arrType: SyncPreviewArrType, section: SyncPreviewSection): boolean {
  return section !== 'metadataProfiles' || arrType === 'lidarr';
}

export function validateSections(
  sections: readonly SyncPreviewSection[],
  arrType: SyncPreviewArrType,
  allowEmpty = false
): void {
  if ((!allowEmpty && sections.length === 0) || sections.length > REVIEW_SECTIONS.length) {
    fail('reviewed sections must be a non-empty bounded collection');
  }

  const seen = new Set<SyncPreviewSection>();
  for (const section of sections) {
    if (!isReviewSection(section) || !supportsSection(arrType, section) || seen.has(section)) {
      fail('reviewed sections are unsupported or duplicated');
    }
    seen.add(section);
  }
}
