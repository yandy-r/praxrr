import type { CanaryArrType, CanaryTarget } from '#lib/server/sync/canary/types.ts';
import { buildPreviewFailure } from '#sync/preview/failureReason.ts';
import type { GeneratePreviewResult } from '#sync/preview/orchestrator.ts';
import type {
  BlockedPrune,
  DelayProfilesPreview,
  EntityChange,
  MediaManagementPreview,
  MetadataProfilesPreview,
  QualityProfilesPreview,
  SyncPreviewFailureCode,
  SyncPreviewFailureReason,
  SyncPreviewSectionOutcome,
  SyncPreviewSummary,
} from '#sync/preview/types.ts';
import type { SectionType } from '#sync/types.ts';

const SECTION_TYPES: readonly SectionType[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
  'metadataProfiles',
];

const FAILURE_CODES: readonly SyncPreviewFailureCode[] = [
  'unreachable',
  'timeout',
  'unauthorized',
  'notFound',
  'rejected',
  'serverError',
  'sectionErrors',
  'executionFailed',
  'stale',
  'internalError',
];

interface PreviewDecodeResult {
  previews: GeneratePreviewResult[];
  hasSectionFailures: boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSectionType(value: unknown): value is SectionType {
  return typeof value === 'string' && SECTION_TYPES.includes(value as SectionType);
}

function isFailureCode(value: unknown): value is SyncPreviewFailureCode {
  return typeof value === 'string' && FAILURE_CODES.includes(value as SyncPreviewFailureCode);
}

export function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));
}

export function fallbackTimestamp(value: string): string {
  return isValidTimestamp(value) ? value : '1970-01-01T00:00:00.000Z';
}

export function canonicalFailure(value: unknown, arrType: CanaryArrType): SyncPreviewFailureReason | null {
  if (!isRecord(value) || !isFailureCode(value.code)) {
    return null;
  }
  return buildPreviewFailure(value.code, arrType);
}

function decodeFieldChange(value: unknown): EntityChange['fields'][number] | null {
  if (
    !isRecord(value) ||
    typeof value.field !== 'string' ||
    (value.type !== 'added' && value.type !== 'changed' && value.type !== 'removed')
  ) {
    return null;
  }
  return {
    field: value.field,
    type: value.type,
    current: value.current,
    desired: value.desired,
  };
}

function decodeEntityChange(value: unknown): EntityChange | null {
  if (
    !isRecord(value) ||
    typeof value.entityType !== 'string' ||
    typeof value.name !== 'string' ||
    (value.action !== 'create' &&
      value.action !== 'update' &&
      value.action !== 'delete' &&
      value.action !== 'unchanged') ||
    (value.remoteId !== null && !Number.isSafeInteger(value.remoteId)) ||
    !Array.isArray(value.fields)
  ) {
    return null;
  }
  if ('managed' in value && typeof value.managed !== 'boolean') {
    return null;
  }
  const fields = value.fields.map(decodeFieldChange);
  if (fields.some((field) => field === null)) {
    return null;
  }
  return {
    entityType: value.entityType,
    name: value.name,
    action: value.action,
    remoteId: value.remoteId as number | null,
    ...(typeof value.managed === 'boolean' ? { managed: value.managed } : {}),
    fields: fields as EntityChange['fields'],
  };
}

function decodeEntities(value: unknown): EntityChange[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entities = value.map(decodeEntityChange);
  return entities.some((entity) => entity === null) ? null : (entities as EntityChange[]);
}

function decodeNullableEntity(value: unknown): EntityChange | null | undefined {
  return value === null ? null : (decodeEntityChange(value) ?? undefined);
}

const QUALITY_SECTION_PRUNE_TYPES: readonly BlockedPrune['entityType'][] = ['customFormat', 'qualityProfile'];
const METADATA_SECTION_PRUNE_TYPES: readonly BlockedPrune['entityType'][] = ['metadataProfile'];

function decodeBlockedPrune(value: unknown, allowedTypes: readonly BlockedPrune['entityType'][]): BlockedPrune | null {
  if (!isRecord(value)) return null;
  const entityType = allowedTypes.find((type) => type === value.entityType);
  if (
    entityType === undefined ||
    !Number.isSafeInteger(value.remoteId) ||
    typeof value.name !== 'string' ||
    typeof value.reason !== 'string'
  ) {
    return null;
  }
  return {
    entityType,
    remoteId: value.remoteId as number,
    name: value.name,
    reason: value.reason,
  };
}

function decodeBlockedPrunes(
  value: unknown,
  allowedTypes: readonly BlockedPrune['entityType'][]
): readonly BlockedPrune[] | null | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const blocked: BlockedPrune[] = [];
  for (const item of value) {
    const decoded = decodeBlockedPrune(item, allowedTypes);
    if (decoded === null) return null;
    blocked.push(decoded);
  }
  return blocked;
}

function decodeQualityProfiles(value: unknown): QualityProfilesPreview | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || value.section !== 'qualityProfiles') return undefined;
  const customFormats = decodeEntities(value.customFormats);
  const qualityProfiles = decodeEntities(value.qualityProfiles);
  const blockedPrunes = decodeBlockedPrunes(value.blockedPrunes, QUALITY_SECTION_PRUNE_TYPES);
  if (!customFormats || !qualityProfiles || blockedPrunes === null) return undefined;
  if (blockedPrunes === undefined) {
    return { section: 'qualityProfiles', customFormats, qualityProfiles };
  }
  return { section: 'qualityProfiles', customFormats, qualityProfiles, blockedPrunes };
}

function decodeDelayProfiles(value: unknown): DelayProfilesPreview | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || value.section !== 'delayProfiles') return undefined;
  const profile = decodeNullableEntity(value.profile);
  return profile !== undefined ? { section: 'delayProfiles', profile } : undefined;
}

function decodeMediaManagement(value: unknown): MediaManagementPreview | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || value.section !== 'mediaManagement') return undefined;
  const naming = decodeNullableEntity(value.naming);
  const qualityDefinitions = decodeEntities(value.qualityDefinitions);
  const mediaSettings = decodeNullableEntity(value.mediaSettings);
  return naming !== undefined && qualityDefinitions && mediaSettings !== undefined
    ? { section: 'mediaManagement', naming, qualityDefinitions, mediaSettings }
    : undefined;
}

function decodeMetadataProfiles(value: unknown): MetadataProfilesPreview | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || value.section !== 'metadataProfiles') return undefined;
  const profile = decodeNullableEntity(value.profile);
  const removedProfiles = value.removedProfiles === undefined ? undefined : decodeEntities(value.removedProfiles);
  const blockedPrunes = decodeBlockedPrunes(value.blockedPrunes, METADATA_SECTION_PRUNE_TYPES);
  if (profile === undefined || removedProfiles === null || blockedPrunes === null) return undefined;
  return {
    section: 'metadataProfiles',
    profile,
    ...(removedProfiles ? { removedProfiles } : {}),
    ...(blockedPrunes ? { blockedPrunes } : {}),
  };
}

function decodeSummary(value: unknown): SyncPreviewSummary | null {
  if (!isRecord(value)) return null;
  const keys = ['totalCreates', 'totalUpdates', 'totalDeletes', 'totalUnchanged'] as const;
  if (keys.some((key) => !Number.isSafeInteger(value[key]) || (value[key] as number) < 0)) return null;
  return {
    totalCreates: value.totalCreates as number,
    totalUpdates: value.totalUpdates as number,
    totalDeletes: value.totalDeletes as number,
    totalUnchanged: value.totalUnchanged as number,
  };
}

function decodeSectionOutcomes(
  value: unknown,
  arrType: CanaryArrType,
  sections: readonly SectionType[]
): SyncPreviewSectionOutcome[] | null {
  if (!Array.isArray(value) || value.length !== sections.length) return null;
  const outcomes: SyncPreviewSectionOutcome[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const outcome = value[index];
    if (!isRecord(outcome) || outcome.section !== sections[index] || typeof outcome.skipped !== 'boolean') return null;
    const failure = outcome.failure === null ? null : canonicalFailure(outcome.failure, arrType);
    if (outcome.failure !== null && failure === null) return null;
    outcomes.push({
      section: outcome.section as SectionType,
      failure,
      skipped: outcome.skipped,
    });
  }
  return outcomes;
}

function decodePreview(
  value: unknown,
  arrType: CanaryArrType,
  targetsById: ReadonlyMap<number, CanaryTarget>
): { preview: GeneratePreviewResult; hasSectionFailure: boolean } | null {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.instanceId) ||
    typeof value.instanceName !== 'string' ||
    value.arrType !== arrType ||
    value.status !== 'ready' ||
    !Number.isSafeInteger(value.createdAtMs) ||
    (value.createdAtMs as number) < 0 ||
    !Array.isArray(value.sections)
  ) {
    return null;
  }

  const target = targetsById.get(value.instanceId as number);
  if (!target || target.instanceName !== value.instanceName) return null;
  const sections = value.sections.filter(isSectionType);
  if (sections.length !== value.sections.length || new Set(sections).size !== sections.length) return null;
  const sectionOutcomes = decodeSectionOutcomes(value.sectionOutcomes, arrType, sections);
  const qualityProfiles = decodeQualityProfiles(value.qualityProfiles);
  const delayProfiles = decodeDelayProfiles(value.delayProfiles);
  const mediaManagement = decodeMediaManagement(value.mediaManagement);
  const metadataProfiles = decodeMetadataProfiles(value.metadataProfiles);
  const summary = decodeSummary(value.summary);
  if (
    !sectionOutcomes ||
    qualityProfiles === undefined ||
    delayProfiles === undefined ||
    mediaManagement === undefined ||
    metadataProfiles === undefined ||
    !summary
  ) {
    return null;
  }

  const payloads: Record<SectionType, unknown> = {
    qualityProfiles,
    delayProfiles,
    mediaManagement,
    metadataProfiles,
  };
  for (const section of SECTION_TYPES) {
    const outcome = sectionOutcomes.find((candidate) => candidate.section === section);
    const payload = payloads[section];
    if ((!outcome || outcome.skipped || outcome.failure !== null) !== (payload === null)) return null;
  }

  return {
    preview: {
      instanceId: value.instanceId as number,
      instanceName: value.instanceName,
      arrType,
      status: 'ready',
      createdAtMs: value.createdAtMs as number,
      sections,
      sectionOutcomes,
      qualityProfiles,
      delayProfiles,
      mediaManagement,
      metadataProfiles,
      summary,
    },
    hasSectionFailure: sectionOutcomes.some((outcome) => outcome.failure !== null),
  };
}

export function decodePreviews(
  value: unknown,
  arrType: CanaryArrType,
  targets: readonly CanaryTarget[]
): PreviewDecodeResult | null {
  if (!Array.isArray(value)) return null;
  const targetsById = new Map(targets.map((target) => [target.instanceId, target]));
  const ids = new Set<number>();
  const previews: GeneratePreviewResult[] = [];
  let hasSectionFailures = false;
  for (const rawPreview of value) {
    const decoded = decodePreview(rawPreview, arrType, targetsById);
    if (!decoded || ids.has(decoded.preview.instanceId)) return null;
    ids.add(decoded.preview.instanceId);
    previews.push(decoded.preview);
    hasSectionFailures ||= decoded.hasSectionFailure;
  }
  return { previews, hasSectionFailures };
}
