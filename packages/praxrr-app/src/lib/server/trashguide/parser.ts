import {
  TRASHGUIDE_ENTITY_TYPES,
  type TrashGuideCfGroupEntity,
  type TrashGuideCustomFormatEntity,
  type TrashGuideNamingEntity,
  type TrashGuideParseInput,
  type TrashGuideParseIssue,
  type TrashGuideParseResult,
  type TrashGuideParsedEntities,
  type TrashGuideParsedEntity,
  type TrashGuideQualityProfileEntity,
  type TrashGuideQualitySizeEntity,
  type TrashGuideSourceFile,
  type TrashGuideSupportedArrType,
  TrashGuideParserError,
} from './types.ts';
import { parseCfGroup, parseCustomFormat } from './parserCustomFormats.ts';
import { parseNaming, parseQualityProfile, parseQualitySize } from './parserQualityEntities.ts';
import {
  assertNoIdentityCollisions,
  deriveStatus,
  sortByIdentity,
  toErrorMessage,
  toSupportedArrType,
} from './parserResults.ts';

export async function parseTrashGuideEntities(input: TrashGuideParseInput): Promise<TrashGuideParseResult> {
  const arrType = toSupportedArrType(input.arr_type);
  if (arrType !== input.discovery.arr_type) {
    throw new TrashGuideParserError(
      'arr_type_mismatch',
      `Parser arr_type "${arrType}" does not match discovery arr_type "${input.discovery.arr_type}"`
    );
  }

  const issues: TrashGuideParseIssue[] = [];
  const customFormats: TrashGuideCustomFormatEntity[] = [];
  const customFormatGroups: TrashGuideCfGroupEntity[] = [];
  const qualityProfiles: TrashGuideQualityProfileEntity[] = [];
  const qualitySizes: TrashGuideQualitySizeEntity[] = [];
  const naming: TrashGuideNamingEntity[] = [];
  let parsedFiles = 0;

  for (const entityType of TRASHGUIDE_ENTITY_TYPES) {
    const files = [...input.discovery.files_by_entity[entityType]].sort((a, b) =>
      a.relative_path.localeCompare(b.relative_path)
    );
    for (const file of files) {
      const parsed = await parseFile(file, arrType, issues);
      if (!parsed) {
        continue;
      }
      parsedFiles += 1;
      switch (parsed.entity_type) {
        case 'custom_format':
          customFormats.push(parsed);
          break;
        case 'custom_format_group':
          customFormatGroups.push(parsed);
          break;
        case 'quality_profile':
          qualityProfiles.push(parsed);
          break;
        case 'quality_size':
          qualitySizes.push(parsed);
          break;
        case 'naming':
          naming.push(parsed);
          break;
      }
    }
  }

  const entities: TrashGuideParsedEntities = {
    custom_formats: customFormats.sort((a, b) => sortByIdentity(a, b)),
    custom_format_groups: customFormatGroups.sort((a, b) => sortByIdentity(a, b)),
    quality_profiles: qualityProfiles.sort((a, b) => sortByIdentity(a, b)),
    quality_sizes: qualitySizes.sort((a, b) => sortByIdentity(a, b)),
    naming: naming.sort((a, b) => sortByIdentity(a, b)),
  };

  const orderedEntities: TrashGuideParsedEntity[] = [
    ...entities.custom_formats,
    ...entities.custom_format_groups,
    ...entities.quality_profiles,
    ...entities.quality_sizes,
    ...entities.naming,
  ];
  assertNoIdentityCollisions(orderedEntities);

  const status = deriveStatus(orderedEntities.length, issues.length);

  return {
    arr_type: arrType,
    status,
    entities,
    ordered_entities: orderedEntities,
    issues,
    parsed_files: parsedFiles,
    failed_files: issues.length,
  };
}

async function parseFile(
  file: TrashGuideSourceFile,
  arrType: TrashGuideSupportedArrType,
  issues: TrashGuideParseIssue[]
): Promise<TrashGuideParsedEntity | null> {
  let fileContents: string;
  try {
    fileContents = await Deno.readTextFile(file.absolute_path);
  } catch (error) {
    issues.push({
      code: 'file_read_error',
      retryable: false,
      entity_type: file.entity_type,
      file_path: file.relative_path,
      message: `Failed to read file: ${toErrorMessage(error)}`,
    });
    return null;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(fileContents);
  } catch (error) {
    issues.push({
      code: 'json_parse_error',
      retryable: false,
      entity_type: file.entity_type,
      file_path: file.relative_path,
      message: `Malformed JSON: ${toErrorMessage(error)}`,
    });
    return null;
  }

  try {
    switch (file.entity_type) {
      case 'custom_format':
        return parseCustomFormat(payload, arrType, file.relative_path);
      case 'custom_format_group':
        return parseCfGroup(payload, arrType, file.relative_path);
      case 'quality_profile':
        return parseQualityProfile(payload, arrType, file.relative_path);
      case 'quality_size':
        return parseQualitySize(payload, arrType, file.relative_path);
      case 'naming':
        return parseNaming(payload, arrType, file.relative_path);
    }
  } catch (error) {
    issues.push({
      code: 'validation_error',
      retryable: false,
      entity_type: file.entity_type,
      file_path: file.relative_path,
      message: toErrorMessage(error),
    });
  }

  return null;
}
