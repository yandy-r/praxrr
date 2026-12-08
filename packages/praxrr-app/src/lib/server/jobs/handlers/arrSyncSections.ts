import type { JobType } from '../queueTypes.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import type { SectionType } from '#lib/server/sync/types.ts';
import { SYNC_SECTION_ORDER, type SyncArrType } from '#lib/server/sync/mappings.ts';

const jobTypeToSection = new Map<JobType, SectionType>([
  ['arr.sync.qualityProfiles', 'qualityProfiles'],
  ['arr.sync.delayProfiles', 'delayProfiles'],
  ['arr.sync.mediaManagement', 'mediaManagement'],
  ['arr.sync.metadataProfiles', 'metadataProfiles'],
]);

const SECTION_SYNC_ORDER: SectionType[] = ['qualityProfiles', 'delayProfiles', 'mediaManagement', 'metadataProfiles'];

function dedupeSections(requestedSections: readonly SectionType[]): SectionType[] {
  const seen = new Set<SectionType>();
  const sections: SectionType[] = [];
  for (const section of requestedSections) {
    if (seen.has(section)) {
      continue;
    }
    seen.add(section);
    sections.push(section);
  }
  return sections;
}

function getSectionSyncStatus(instanceId: number, section: SectionType): string {
  const configStatus = arrSyncQueries.getSyncConfigStatus(instanceId);
  switch (section) {
    case 'qualityProfiles':
      return configStatus.qualityProfiles.syncStatus;
    case 'delayProfiles':
      return configStatus.delayProfiles.syncStatus;
    case 'mediaManagement':
      return configStatus.mediaManagement.syncStatus;
    case 'metadataProfiles':
      return configStatus.metadataProfiles.syncStatus;
  }
}

export function getSectionsInProgress(instanceId: number): SectionType[] {
  return SECTION_SYNC_ORDER.filter((section) => getSectionSyncStatus(instanceId, section) === 'in_progress');
}

export function setSectionStatusPending(instanceId: number, section: SectionType): void {
  switch (section) {
    case 'qualityProfiles':
      arrSyncQueries.setQualityProfilesStatusPending(instanceId);
      return;
    case 'delayProfiles':
      arrSyncQueries.setDelayProfilesStatusPending(instanceId);
      return;
    case 'mediaManagement':
      arrSyncQueries.setMediaManagementStatusPending(instanceId);
      return;
    case 'metadataProfiles':
      arrSyncQueries.setMetadataProfilesStatusPending(instanceId);
      return;
  }
}

export function setSectionsStatusPending(instanceId: number, sections: readonly SectionType[]): void {
  for (const section of dedupeSections(sections)) {
    setSectionStatusPending(instanceId, section);
  }
}

function parseLegacySections(payload: Record<string, unknown>): SectionType[] | null {
  const raw = payload.sections ?? payload.section;
  if (Array.isArray(raw)) {
    const sections = raw.filter(
      (value): value is SectionType =>
        value === 'qualityProfiles' ||
        value === 'delayProfiles' ||
        value === 'mediaManagement' ||
        value === 'metadataProfiles'
    );
    return sections.length > 0 ? sections : null;
  }

  if (typeof raw === 'string') {
    if (
      raw === 'qualityProfiles' ||
      raw === 'delayProfiles' ||
      raw === 'mediaManagement' ||
      raw === 'metadataProfiles'
    ) {
      return [raw];
    }
  }

  return null;
}

export function resolveSections(jobType: JobType, payload: Record<string, unknown>): SectionType[] {
  const mapped = jobTypeToSection.get(jobType);
  if (mapped) return [mapped];
  if (jobType !== 'arr.sync') return [];
  return parseLegacySections(payload) ?? SYNC_SECTION_ORDER;
}

export function toSyncArrType(arrType: string): SyncArrType | null {
  if (arrType === 'radarr' || arrType === 'sonarr' || arrType === 'lidarr') {
    return arrType;
  }

  return null;
}
