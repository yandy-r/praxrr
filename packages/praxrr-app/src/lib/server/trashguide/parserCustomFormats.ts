import {
  type TrashGuideCfGroupEntity,
  type TrashGuideCfGroupFormatItem,
  type TrashGuideCustomFormatEntity,
  type TrashGuideCustomFormatSpecification,
  type TrashGuideSupportedArrType,
} from './types.ts';
import {
  asArray,
  asRecord,
  readOptionalString,
  readRequiredBoolean,
  readRequiredString,
  readRequiredTrashId,
  readRequiredValue,
  sortRecordDeep,
} from './parserFields.ts';

export function parseCustomFormat(
  payload: unknown,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): TrashGuideCustomFormatEntity {
  const record = asRecord(payload, `${filePath}: root`);
  const trashId = readRequiredTrashId(record, `${filePath}: trash_id`);
  const name = readRequiredString(record, 'name', filePath);
  const includeInRename = readRequiredBoolean(record, 'includeCustomFormatWhenRenaming', filePath);

  const rawScoresValue = record.trash_scores;
  const rawScores = rawScoresValue != null ? asRecord(rawScoresValue, `${filePath}: trash_scores`) : {};
  const scores: Record<string, number> = {};
  for (const [scoreName, value] of Object.entries(rawScores)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${filePath}: trash_scores.${scoreName} must be a finite number`);
    }
    scores[scoreName] = value;
  }

  const rawSpecifications = asArray(
    readRequiredValue(record, 'specifications', filePath),
    `${filePath}: specifications`
  );
  const specifications: TrashGuideCustomFormatSpecification[] = rawSpecifications.map((value, index) =>
    parseCustomFormatSpecification(value, filePath, index)
  );

  return {
    entity_type: 'custom_format',
    arr_type: arrType,
    trash_id: trashId,
    file_path: filePath,
    name,
    description: readOptionalString(record, 'trash_description'),
    regex_url: readOptionalString(record, 'trash_regex'),
    include_in_rename: includeInRename,
    scores: Object.fromEntries(Object.entries(scores).sort(([a], [b]) => a.localeCompare(b))),
    specifications,
  };
}

export function parseCustomFormatSpecification(
  value: unknown,
  filePath: string,
  index: number
): TrashGuideCustomFormatSpecification {
  const record = asRecord(value, `${filePath}: specifications[${index}]`);
  const fields = asRecord(
    readRequiredValue(record, 'fields', `${filePath}: specifications[${index}]`),
    `${filePath}: specifications[${index}].fields`
  );

  return {
    name: readRequiredString(record, 'name', `${filePath}: specifications[${index}]`),
    implementation: readRequiredString(record, 'implementation', `${filePath}: specifications[${index}]`),
    negate: readRequiredBoolean(record, 'negate', `${filePath}: specifications[${index}]`),
    required: readRequiredBoolean(record, 'required', `${filePath}: specifications[${index}]`),
    fields: sortRecordDeep(fields),
  };
}

export function parseCfGroup(
  payload: unknown,
  arrType: TrashGuideSupportedArrType,
  filePath: string
): TrashGuideCfGroupEntity {
  const record = asRecord(payload, `${filePath}: root`);
  const trashId = readRequiredTrashId(record, `${filePath}: trash_id`);
  const name = readRequiredString(record, 'name', filePath);

  const qualityProfilesRaw = asRecord(
    readRequiredValue(record, 'quality_profiles', filePath),
    `${filePath}: quality_profiles`
  );
  const includeRaw = asRecord(
    readRequiredValue(qualityProfilesRaw, 'include', `${filePath}: quality_profiles`),
    `${filePath}: quality_profiles.include`
  );
  const include: Record<string, string> = {};
  for (const [profileName, value] of Object.entries(includeRaw)) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${filePath}: quality_profiles.include["${profileName}"] must be a non-empty string`);
    }
    include[profileName] = value.trim();
  }

  const rawCustomFormats = asArray(
    readRequiredValue(record, 'custom_formats', filePath),
    `${filePath}: custom_formats`
  );
  const customFormats: TrashGuideCfGroupFormatItem[] = rawCustomFormats.map((value, index) => {
    const context = `${filePath}: custom_formats[${index}]`;
    const cfRecord = asRecord(value, context);
    return {
      name: readRequiredString(cfRecord, 'name', context),
      trash_id: readRequiredTrashId(cfRecord, context),
      required: typeof cfRecord.required === 'boolean' ? cfRecord.required : true,
    };
  });

  return {
    entity_type: 'custom_format_group',
    arr_type: arrType,
    trash_id: trashId,
    file_path: filePath,
    name,
    description: readOptionalString(record, 'trash_description'),
    default: typeof record.default === 'boolean' ? record.default : false,
    custom_formats: customFormats,
    quality_profiles: { include },
  };
}
