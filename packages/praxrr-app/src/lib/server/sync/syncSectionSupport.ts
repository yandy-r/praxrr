/**
 * Sync section and media-management subsection support per Arr type.
 */

import type { ArrSyncSurface } from '#shared/arr/capabilities.ts';
import { type ArrFeatureAvailability, resolveArrCapability } from '#shared/arr/compatibility.ts';
import type { SectionType } from './types.ts';
import type { SyncArrType } from './mappingArrType.ts';

const BASE_SYNC_SECTION_ORDER: Exclude<SectionType, 'metadataProfiles'>[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
];

export const SYNC_SECTION_ORDER: SectionType[] = [...BASE_SYNC_SECTION_ORDER, 'metadataProfiles'];

const SUPPORTED_SYNC_SECTIONS: Record<SyncArrType, readonly SectionType[]> = {
  radarr: BASE_SYNC_SECTION_ORDER,
  sonarr: BASE_SYNC_SECTION_ORDER,
  lidarr: SYNC_SECTION_ORDER,
};

const BASE_SYNC_MEDIA_MANAGEMENT_SUBSECTIONS = ['mediaSettings', 'naming', 'qualityDefinitions'] as const;

export type MediaManagementSubsection = (typeof BASE_SYNC_MEDIA_MANAGEMENT_SUBSECTIONS)[number];

const SUPPORTED_MEDIA_MANAGEMENT_SUBSECTIONS: Record<SyncArrType, readonly MediaManagementSubsection[]> = {
  radarr: BASE_SYNC_MEDIA_MANAGEMENT_SUBSECTIONS,
  sonarr: BASE_SYNC_MEDIA_MANAGEMENT_SUBSECTIONS,
  lidarr: BASE_SYNC_MEDIA_MANAGEMENT_SUBSECTIONS,
};

const UNSUPPORTED_SYNC_SECTION_REASONS: Partial<Record<SyncArrType, Partial<Record<SectionType, string>>>> = {};

const UNSUPPORTED_MEDIA_MANAGEMENT_SUBSECTION_REASONS: Partial<
  Record<SyncArrType, Partial<Record<MediaManagementSubsection, string>>>
> = {};

export function isSyncSectionSupported(arrType: SyncArrType, section: SectionType): boolean {
  return SUPPORTED_SYNC_SECTIONS[arrType].includes(section);
}

export function isMediaManagementSubsectionSupported(
  arrType: SyncArrType,
  subsection: MediaManagementSubsection
): boolean {
  return SUPPORTED_MEDIA_MANAGEMENT_SUBSECTIONS[arrType].includes(subsection);
}

export function getUnsupportedSyncSectionReason(arrType: SyncArrType, section: SectionType): string | null {
  if (isSyncSectionSupported(arrType, section)) {
    return null;
  }

  return UNSUPPORTED_SYNC_SECTION_REASONS[arrType]?.[section] ?? `Section ${section} is not supported for ${arrType}`;
}

/**
 * Bridge from a sync section to the capability sync surface that gates it. A
 * total Record forces a compile-time error if a new SectionType is added
 * without wiring it to a surface (mirrors PARITY_ENTITY_TO_SYNC_SURFACE).
 */
const SECTION_TO_SYNC_SURFACE: Record<SectionType, ArrSyncSurface> = {
  qualityProfiles: 'quality_profiles',
  delayProfiles: 'delay_profiles',
  mediaManagement: 'media_management',
  metadataProfiles: 'metadata_profiles',
};

/**
 * Resolve a sync section's availability for a detected application version,
 * layering the version dimension on top of the static section-support check.
 * The base capability is a hard floor — an app that never supports the section
 * resolves to `unavailable` regardless of version.
 */
export function resolveSyncSectionAvailability(
  arrType: SyncArrType,
  section: SectionType,
  detectedVersion: string | null | undefined
): ArrFeatureAvailability {
  return resolveArrCapability(arrType, SECTION_TO_SYNC_SURFACE[section], detectedVersion);
}

export function getUnsupportedMediaManagementSubsectionReason(
  arrType: SyncArrType,
  subsection: MediaManagementSubsection
): string | null {
  if (isMediaManagementSubsectionSupported(arrType, subsection)) {
    return null;
  }

  return (
    UNSUPPORTED_MEDIA_MANAGEMENT_SUBSECTION_REASONS[arrType]?.[subsection] ??
    `Media management subsection ${subsection} is not supported for ${arrType}`
  );
}
