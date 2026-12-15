import type { ConditionData } from '#shared/pcd/display.ts';
import type { PortableCustomFormat } from '#shared/pcd/portable.ts';
import type {
  TrashGuideCustomFormatEntity,
  TrashGuideCustomFormatSpecification,
  TrashGuideParsedEntity,
} from '../types.ts';
import { TrashGuideTransformError } from '../transformerErrors.ts';
import {
  resolveIndexerFlagValue,
  resolveLanguageValue,
  resolveQualityModifierValue,
  resolveReleaseTypeValue,
  resolveResolutionValue,
  resolveSourceValue,
} from './conditionValues.ts';

export function toPortableCustomFormat(entity: TrashGuideParsedEntity): PortableCustomFormat {
  if (entity.entity_type !== 'custom_format') {
    throw new Error(`Unsupported transform mapping for entity type "${entity.entity_type}"`);
  }

  const conditions = entity.specifications.map((spec) => toConditionData(entity, spec));

  return {
    name: entity.name,
    description: entity.description,
    includeInRename: entity.include_in_rename,
    tags: [],
    conditions,
    tests: [],
  };
}

/**
 * Convert one TRaSH specification to condition data. Shared by the TRaSH import/sync transform
 * and the score simulator so both read numeric enum values the same way.
 */
export function toConditionData(
  entity: TrashGuideCustomFormatEntity,
  spec: TrashGuideCustomFormatSpecification
): ConditionData {
  const normalizedType = mapSpecificationImplementation(spec.implementation);
  const base: ConditionData = {
    name: spec.name,
    type: normalizedType,
    arrType: entity.arr_type,
    negate: spec.negate,
    required: spec.required,
  };
  const context = `${entity.name}:${spec.name}`;
  // Enum conditions fall back to the spec name when TRaSH omits the value.
  const readEnumValue = (): string => readRequiredStringField(spec.fields, ['value'], context, spec.name);

  switch (normalizedType) {
    case 'release_title':
    case 'edition':
    case 'release_group':
      return {
        ...base,
        patterns: [
          {
            name: spec.name,
            pattern: readRequiredStringField(spec.fields, ['value', 'pattern', 'regex'], context),
          },
        ],
      };
    case 'language':
      return {
        ...base,
        languages: [
          {
            name: resolveLanguageValue(readEnumValue(), entity.arr_type),
            except: readOptionalBooleanField(spec.fields, ['exceptLanguage'], false),
          },
        ],
      };
    case 'source':
      return { ...base, sources: [resolveSourceValue(readEnumValue(), entity.arr_type)] };
    case 'resolution':
      return { ...base, resolutions: [resolveResolutionValue(readEnumValue())] };
    case 'quality_modifier':
      return { ...base, qualityModifiers: [resolveQualityModifierValue(readEnumValue())] };
    case 'release_type':
      return { ...base, releaseTypes: [resolveReleaseTypeValue(readEnumValue())] };
    case 'indexer_flag':
      return { ...base, indexerFlags: [resolveIndexerFlagValue(readEnumValue(), entity.arr_type)] };
    case 'size':
      return {
        ...base,
        size: {
          minBytes: readOptionalNumberField(spec.fields, ['min', 'minSize', 'minimum']),
          maxBytes: readOptionalNumberField(spec.fields, ['max', 'maxSize', 'maximum']),
        },
      };
    case 'year':
      return {
        ...base,
        years: {
          minYear: readOptionalNumberField(spec.fields, ['min', 'minimum']),
          maxYear: readOptionalNumberField(spec.fields, ['max', 'maximum']),
        },
      };
  }

  throw new Error(`Unsupported normalized condition type: ${normalizedType}`);
}

function mapSpecificationImplementation(value: string): ConditionData['type'] {
  switch (value) {
    case 'ReleaseTitleSpecification':
      return 'release_title';
    case 'LanguageSpecification':
      return 'language';
    case 'SourceSpecification':
      return 'source';
    case 'ResolutionSpecification':
      return 'resolution';
    case 'QualityModifierSpecification':
      return 'quality_modifier';
    case 'ReleaseTypeSpecification':
      return 'release_type';
    case 'IndexerFlagSpecification':
      return 'indexer_flag';
    case 'SizeSpecification':
      return 'size';
    case 'YearSpecification':
      return 'year';
    case 'EditionSpecification':
      return 'edition';
    case 'ReleaseGroupSpecification':
      return 'release_group';
    default:
      throw new TrashGuideTransformError(
        'unsupported_spec_implementation',
        `Unsupported TRaSH specification implementation "${value}"`
      );
  }
}

function readRequiredStringField(
  fields: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  context: string,
  fallback?: string
): string {
  const fallbackValue = typeof fallback === 'string' ? fallback.trim() : '';
  const value = readOptionalStringField(fields, keys);
  if (value !== null) {
    return value;
  }

  if (fallbackValue.length > 0) {
    return fallbackValue;
  }

  throw new Error(`Missing required TRaSH specification string field (${keys.join(', ')}) for ${context}`);
}

function readOptionalStringField(fields: Readonly<Record<string, unknown>>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }
    // TRaSH stores enum conditions as numeric Arr ids.
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function readOptionalBooleanField(
  fields: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  defaultValue: boolean
): boolean {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'boolean') {
      return value;
    }
  }
  return defaultValue;
}

function readOptionalNumberField(fields: Readonly<Record<string, unknown>>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}
