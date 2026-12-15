import type { components } from '#api/v1.d.ts';
import type {
  BlockedPrune,
  EntityChange,
  SyncPreviewResult,
  SyncPreviewSection,
  SyncPreviewSummary,
} from '#sync/preview/types.ts';

type SyncPreviewTriggerStatus = 'idle' | 'generating' | 'error' | 'ready';
export type SyncPreviewApplyInvalidationCode = components['schemas']['SyncPreviewApplyInvalidationCode'];

export type ReviewInvalidation = {
  code: SyncPreviewApplyInvalidationCode;
  title: string;
  message: string;
  changedSections: readonly SyncPreviewSection[];
};

export type SyncPreviewRouteState = {
  previewId: string | null;
  status: SyncPreviewTriggerStatus;
  summary: SyncPreviewSummary | null;
  error: string | null;
  recoveryAction: string | null;
};

export type StalenessState = {
  ageMs: number;
  shouldWarn: boolean;
  shouldBlock: boolean;
};

export type SectionGroup = {
  section: SyncPreviewSection;
  title: string;
  entities: readonly EntityChange[];
  /** Ledger-owned entities this section keeps because they are, or may be, in use. */
  blockedPrunes: readonly BlockedPrune[];
  actionSummary: {
    total: number;
    create: number;
    update: number;
    delete: number;
    unchanged: number;
  };
};

export type PreviewCoverage = {
  status: 'complete' | 'partial' | 'unavailable';
  label: string;
  detail: string;
};

export const UNAVAILABLE_PREVIEW_COVERAGE: PreviewCoverage = {
  status: 'unavailable',
  label: 'Coverage unavailable',
  detail: 'This preview does not contain section coverage records.',
};

export const sectionLabels: Record<SyncPreviewSection, string> = {
  qualityProfiles: 'Quality Profiles',
  delayProfiles: 'Delay Profiles',
  mediaManagement: 'Media Management',
  metadataProfiles: 'Metadata Profiles',
};

export const arrLabels: Record<SyncPreviewResult['arrType'], string> = {
  radarr: 'Radarr',
  sonarr: 'Sonarr',
  lidarr: 'Lidarr',
};

export function formatAge(ageMs: number): string {
  const totalSeconds = Math.floor(ageMs / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);

  if (totalMinutes < 1) {
    return `${totalSeconds}s old`;
  }
  if (totalMinutes < 60) {
    return `${totalMinutes}m old`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  return `${totalHours}h old`;
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function countByAction(entities: readonly EntityChange[]) {
  const values = {
    total: entities.length,
    create: 0,
    update: 0,
    delete: 0,
    unchanged: 0,
  };

  for (const entity of entities) {
    switch (entity.action) {
      case 'create':
        values.create++;
        break;
      case 'update':
        values.update++;
        break;
      case 'delete':
        if (entity.managed === true) values.delete++;
        break;
      case 'unchanged':
        values.unchanged++;
        break;
    }
  }

  return values;
}

function pluralize(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

function flattenSectionEntities(
  sectionChanges: readonly EntityChange[] | EntityChange | null
): readonly EntityChange[] {
  if (!sectionChanges) return [];
  if (Array.isArray(sectionChanges)) {
    return sectionChanges;
  }
  return [sectionChanges as EntityChange];
}

export function collectSectionGroups(snapshot: SyncPreviewResult): SectionGroup[] {
  const groups: SectionGroup[] = [];

  if (snapshot.qualityProfiles) {
    const entities = [...snapshot.qualityProfiles.customFormats, ...snapshot.qualityProfiles.qualityProfiles];
    const blockedPrunes = snapshot.qualityProfiles.blockedPrunes ?? [];
    if (entities.length > 0 || blockedPrunes.length > 0) {
      groups.push({
        section: 'qualityProfiles',
        title: sectionLabels.qualityProfiles,
        entities,
        blockedPrunes,
        actionSummary: countByAction(entities),
      });
    }
  }

  if (snapshot.delayProfiles) {
    const entities = flattenSectionEntities(snapshot.delayProfiles.profile);
    if (entities.length > 0) {
      groups.push({
        section: 'delayProfiles',
        title: sectionLabels.delayProfiles,
        entities,
        blockedPrunes: [],
        actionSummary: countByAction(entities),
      });
    }
  }

  if (snapshot.mediaManagement) {
    const entities = [
      ...snapshot.mediaManagement.qualityDefinitions,
      ...flattenSectionEntities(snapshot.mediaManagement.naming),
      ...flattenSectionEntities(snapshot.mediaManagement.mediaSettings),
    ];
    if (entities.length > 0) {
      groups.push({
        section: 'mediaManagement',
        title: sectionLabels.mediaManagement,
        entities,
        blockedPrunes: [],
        actionSummary: countByAction(entities),
      });
    }
  }

  if (snapshot.metadataProfiles) {
    const entities = [
      ...flattenSectionEntities(snapshot.metadataProfiles.profile),
      ...(snapshot.metadataProfiles.removedProfiles ?? []),
    ];
    const blockedPrunes = snapshot.metadataProfiles.blockedPrunes ?? [];
    if (entities.length > 0 || blockedPrunes.length > 0) {
      groups.push({
        section: 'metadataProfiles',
        title: sectionLabels.metadataProfiles,
        entities,
        blockedPrunes,
        actionSummary: countByAction(entities),
      });
    }
  }

  return groups;
}

export function getSectionSummaryText(values: SectionGroup['actionSummary']): string {
  return `${pluralize(values.create, 'create')}, ${pluralize(values.update, 'update')}, ${values.delete} to delete, ${pluralize(values.unchanged, 'unchanged')}`;
}

export function resolveCoverage(snapshot: SyncPreviewResult): PreviewCoverage {
  const outcomes = snapshot.sectionOutcomes;
  if (outcomes.length === 0) {
    return UNAVAILABLE_PREVIEW_COVERAGE;
  }

  const includedCount = outcomes.filter((outcome) => outcome.failure === null && !outcome.skipped).length;
  const complete = includedCount === outcomes.length && !snapshot.failure;
  return {
    status: complete ? 'complete' : 'partial',
    label: complete ? 'Complete coverage' : 'Partial coverage',
    detail: `${includedCount} of ${outcomes.length} preview sections were included without a recorded skip or failure.`,
  };
}
