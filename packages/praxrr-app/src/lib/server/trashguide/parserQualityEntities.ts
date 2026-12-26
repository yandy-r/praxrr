import {
  type TrashGuideNamingEntity,
  type TrashGuideQualityProfileEntity,
  type TrashGuideQualityProfileFormatItem,
  type TrashGuideQualityProfileItem,
  type TrashGuideQualitySizeEntity,
  type TrashGuideQualitySizeEntry,
  type TrashGuideSupportedArrType,
  asTrashGuideId,
  toTrashGuideId,
  isTrashGuideId,
} from './types.ts';
import { isRecord } from '#shared/utils/isRecord.ts';
import {
  asArray,
  asRecord,
  getFileStem,
  readNestedItemNames,
  readOptionalNumber,
  readOptionalString,
  readOptionalTrashGuideId,
  readRequiredBoolean,
  readRequiredNumber,
  readRequiredString,
  readRequiredTrashId,
  readRequiredValue,
  readStringArray,
  sortRecordDeep,
} from './parserFields.ts';

export function parseQualityProfile(
  payload: unknown,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): TrashGuideQualityProfileEntity {
  const record = asRecord(payload, `${filePath}: root`);
  const trashId = readRequiredTrashId(record, `${filePath}: trash_id`);

  const items = asArray(readRequiredValue(record, 'items', filePath), `${filePath}: items`).map((value, index) =>
    parseQualityProfileItem(value, filePath, index)
  );
  const formatItems = parseQualityProfileFormatItems(record, filePath);

  return {
    entity_type: 'quality_profile',
    arr_type: arrType,
    trash_id: trashId,
    file_path: filePath,
    name: readRequiredString(record, 'name', filePath),
    description: readOptionalString(record, 'trash_description'),
    source_url: readOptionalString(record, 'trash_url'),
    score_set: readOptionalString(record, 'trash_score_set'),
    group: readOptionalNumber(record, 'group'),
    upgrade_allowed: readRequiredBoolean(record, 'upgradeAllowed', filePath),
    cutoff: readRequiredString(record, 'cutoff', filePath),
    min_format_score: readRequiredNumber(record, 'minFormatScore', filePath),
    cutoff_format_score: readRequiredNumber(record, 'cutoffFormatScore', filePath),
    min_upgrade_format_score: readRequiredNumber(record, 'minUpgradeFormatScore', filePath),
    language: readOptionalString(record, 'language'),
    items,
    format_items: formatItems.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function parseQualityProfileItem(value: unknown, filePath: string, index: number): TrashGuideQualityProfileItem {
  const context = `${filePath}: items[${index}]`;
  const record = asRecord(value, context);
  const directQualities = readStringArray(record.qualities, `${context}.qualities`);
  const nestedQualities = readNestedItemNames(record.items, `${context}.items`);
  return {
    name: readRequiredString(record, 'name', context),
    allowed: readRequiredBoolean(record, 'allowed', context),
    qualities: directQualities.length > 0 ? directQualities : nestedQualities,
  };
}

export function parseQualityProfileFormatItems(
  record: Record<string, unknown>,
  filePath: string
): TrashGuideQualityProfileFormatItem[] {
  const value = readRequiredValue(record, 'formatItems', filePath);
  if (Array.isArray(value)) {
    return value.map((item, index) => parseQualityProfileFormatItem(item, `${filePath}: formatItems[${index}]`));
  }

  if (isRecord(value)) {
    return Object.entries(value)
      .map(([name, entryValue]) => {
        if (typeof entryValue === 'number' && Number.isFinite(entryValue)) {
          return {
            name,
            score: entryValue,
            custom_format_trash_id: null,
          } satisfies TrashGuideQualityProfileFormatItem;
        }
        if (typeof entryValue === 'string' && isTrashGuideId(entryValue)) {
          return {
            name,
            score: null,
            custom_format_trash_id: toTrashGuideId(entryValue),
          } satisfies TrashGuideQualityProfileFormatItem;
        }
        throw new Error(`${filePath}: formatItems["${name}"] must be a numeric score or a 32-char trash_id reference`);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  throw new Error(`${filePath}: formatItems must be an array or object`);
}

export function parseQualityProfileFormatItem(value: unknown, context: string): TrashGuideQualityProfileFormatItem {
  const record = asRecord(value, context);
  const name = readRequiredString(record, 'name', context);
  const score = readOptionalNumber(record, 'score');
  const trashId = readOptionalTrashGuideId(record, context);
  if (score === null && trashId === null) {
    throw new Error(`${context}: each format item requires either score or trash_id`);
  }
  return {
    name,
    score,
    custom_format_trash_id: trashId,
  };
}

export function parseQualitySize(
  payload: unknown,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): TrashGuideQualitySizeEntity {
  const record = asRecord(payload, `${filePath}: root`);
  const profileType = readRequiredString(record, 'type', filePath).toLowerCase();
  validateQualitySizeCompatibility(profileType, arrType, filePath);
  const name = getFileStem(filePath);

  const rawQualities = asArray(readRequiredValue(record, 'qualities', filePath), `${filePath}: qualities`);
  const qualities: TrashGuideQualitySizeEntry[] = rawQualities.map((value, index) =>
    parseQualitySizeEntry(value, `${filePath}: qualities[${index}]`)
  );

  const explicitTrashId = readOptionalTrashGuideId(record, `${filePath}: trash_id`);
  const generatedId = `quality-size:${arrType}:${profileType}`;
  const trashId = explicitTrashId ?? asTrashGuideId(generatedId);

  return {
    entity_type: 'quality_size',
    arr_type: arrType,
    trash_id: trashId,
    file_path: filePath,
    name,
    profile_type: profileType,
    qualities,
  };
}

export function parseQualitySizeEntry(value: unknown, context: string): TrashGuideQualitySizeEntry {
  const record = asRecord(value, context);
  return {
    quality: readRequiredString(record, 'quality', context),
    min: readRequiredNumber(record, 'min', context),
    preferred: readRequiredNumber(record, 'preferred', context),
    max: readRequiredNumber(record, 'max', context),
  };
}

export function parseNaming(
  payload: unknown,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): TrashGuideNamingEntity {
  const record = asRecord(payload, `${filePath}: root`);
  validateNamingCompatibility(record, arrType, filePath);
  const name = getFileStem(filePath);
  const generatedId = `naming:${arrType}:${name}`;
  return {
    entity_type: 'naming',
    arr_type: arrType,
    trash_id: asTrashGuideId(generatedId),
    file_path: filePath,
    name,
    templates: sortRecordDeep(record),
  };
}

export function validateQualitySizeCompatibility(
  profileType: string,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): void {
  const isSupportedProfileType = profileType === 'movie' || profileType === 'series' || profileType === 'anime';
  if (!isSupportedProfileType) {
    throw new Error(`${filePath}: quality size type "${profileType}" is unsupported`);
  }

  if (arrType === 'radarr' && profileType === 'series') {
    throw new Error(`${filePath}: quality size type "${profileType}" is incompatible with arr_type "${arrType}"`);
  }
  if (arrType === 'sonarr' && profileType === 'movie') {
    throw new Error(`${filePath}: quality size type "${profileType}" is incompatible with arr_type "${arrType}"`);
  }
}

export function validateNamingCompatibility(
  payload: Readonly<Record<string, unknown>>,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): void {
  if (arrType === 'radarr') {
    validateTemplateObject(payload.folder, `${filePath}: folder`);
    validateTemplateObject(payload.file, `${filePath}: file`);
    return;
  }

  validateTemplateObject(payload.series, `${filePath}: series`);
  validateTemplateObject(payload.episodes, `${filePath}: episodes`);
}

export function validateTemplateObject(value: unknown, context: string): void {
  const record = asRecord(value, context);
  for (const [key, entryValue] of Object.entries(record)) {
    if (typeof entryValue === 'string') {
      continue;
    }
    if (isRecord(entryValue)) {
      validateTemplateObject(entryValue, `${context}.${key}`);
      continue;
    }
    throw new Error(`${context}.${key} must be a string or nested object`);
  }
}
