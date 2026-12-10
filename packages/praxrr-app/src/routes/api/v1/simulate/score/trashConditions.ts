import { error } from '@sveltejs/kit';
import type {
  TrashGuideCustomFormatEntity,
  TrashGuideCustomFormatSpecification,
} from '#lib/server/trashguide/types.ts';
import type { ConditionData } from '#shared/pcd/display.ts';

function readOptionalStringField(fields: Readonly<Record<string, unknown>>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'string') {
      const normalized = value.trim();
      if (normalized.length > 0) {
        return normalized;
      }
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }

  return null;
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

  throw error(500, `Missing required TRaSH specification string field (${keys.join(', ')}) for ${context}`);
}

function readOptionalNumberField(fields: Readonly<Record<string, unknown>>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }

  return null;
}

function readOptionalBooleanField(
  fields: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  fallback: boolean
): boolean {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'boolean') {
      return value;
    }
  }

  return fallback;
}

// Radarr QualitySource enum → canonical name (matches parser enum values)
const radarrSourceById: Record<number, string> = {
  0: 'unknown',
  1: 'cam',
  2: 'telesync',
  3: 'telecine',
  4: 'workprint',
  5: 'dvd',
  6: 'television',
  7: 'webdl',
  8: 'webrip',
  9: 'bluray',
};

// Sonarr QualitySource enum → canonical name (different numbering from Radarr)
const sonarrSourceById: Record<number, string> = {
  0: 'unknown',
  1: 'television',
  2: 'television',
  3: 'webdl',
  4: 'webrip',
  5: 'dvd',
  6: 'bluray',
  7: 'bluray',
};

// Resolution enum → canonical name (same across Sonarr/Radarr, uses pixel counts)
const resolutionById: Record<number, string> = {
  0: 'unknown',
  360: '360p',
  480: '480p',
  540: '540p',
  576: '576p',
  720: '720p',
  1080: '1080p',
  2160: '2160p',
};

// QualityModifier enum → canonical name (same across Sonarr/Radarr)
const modifierById: Record<number, string> = {
  0: 'none',
  1: 'regional',
  2: 'screener',
  3: 'rawhd',
  4: 'brdisk',
  5: 'remux',
};

// ReleaseType enum → canonical name (Sonarr-specific, Radarr doesn't use)
const releaseTypeById: Record<number, string> = {
  0: 'unknown',
  1: 'single_episode',
  2: 'multi_episode',
  3: 'season_pack',
};

// Language enum → canonical name (same across Sonarr/Radarr, includes special IDs)
const languageById: Record<number, string> = {
  [-2]: 'Original',
  [-1]: 'Any',
  0: 'Unknown',
  1: 'English',
  2: 'French',
  3: 'Spanish',
  4: 'German',
  5: 'Italian',
  6: 'Danish',
  7: 'Dutch',
  8: 'Japanese',
  9: 'Icelandic',
  10: 'Chinese',
  11: 'Russian',
  12: 'Polish',
  13: 'Vietnamese',
  14: 'Swedish',
  15: 'Norwegian',
  16: 'Finnish',
  17: 'Turkish',
  18: 'Portuguese',
  19: 'Flemish',
  20: 'Greek',
  21: 'Korean',
  22: 'Hungarian',
  23: 'Hebrew',
  24: 'Lithuanian',
  25: 'Czech',
  26: 'Hindi',
  27: 'Romanian',
  28: 'Thai',
  29: 'Bulgarian',
  30: 'Portuguese (BR)',
  31: 'Arabic',
  32: 'Ukrainian',
  33: 'Persian',
  34: 'Bengali',
  35: 'Slovak',
  36: 'Latvian',
  37: 'Spanish (Latino)',
  38: 'Catalan',
  39: 'Croatian',
  40: 'Serbian',
  41: 'Bosnian',
  42: 'Estonian',
  43: 'Tamil',
  44: 'Indonesian',
  45: 'Telugu',
  46: 'Macedonian',
  47: 'Slovenian',
  48: 'Malayalam',
  49: 'Kannada',
  50: 'Albanian',
  51: 'Afrikaans',
  52: 'Marathi',
  53: 'Tagalog',
  54: 'Urdu',
  55: 'Romansh',
  56: 'Mongolian',
  57: 'Georgian',
  58: 'Original',
};

function resolveNumericEnum(rawValue: string, map: Record<number, string>, fallback: string): string {
  if (/^-?\d+$/.test(rawValue)) {
    return map[Number(rawValue)] ?? fallback;
  }
  return rawValue;
}

function getSourceMap(arrType: string): Record<number, string> {
  return arrType === 'sonarr' ? sonarrSourceById : radarrSourceById;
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
      throw error(500, `Unsupported TRaSH specification implementation "${value}"`);
  }
}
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
    case 'language': {
      const rawLang = readRequiredStringField(spec.fields, ['value'], context, spec.name);
      return {
        ...base,
        languages: [
          {
            name: resolveNumericEnum(rawLang, languageById, rawLang),
            except: readOptionalBooleanField(spec.fields, ['exceptLanguage'], false),
          },
        ],
      };
    }
    case 'source': {
      const rawSource = readRequiredStringField(spec.fields, ['value'], context, spec.name);
      return {
        ...base,
        sources: [resolveNumericEnum(rawSource, getSourceMap(entity.arr_type), rawSource)],
      };
    }
    case 'resolution': {
      const rawRes = readRequiredStringField(spec.fields, ['value'], context, spec.name);
      return {
        ...base,
        resolutions: [resolveNumericEnum(rawRes, resolutionById, rawRes)],
      };
    }
    case 'quality_modifier': {
      const rawMod = readRequiredStringField(spec.fields, ['value'], context, spec.name);
      return {
        ...base,
        qualityModifiers: [resolveNumericEnum(rawMod, modifierById, rawMod)],
      };
    }
    case 'release_type': {
      const rawRt = readRequiredStringField(spec.fields, ['value'], context, spec.name);
      return {
        ...base,
        releaseTypes: [resolveNumericEnum(rawRt, releaseTypeById, rawRt)],
      };
    }
    case 'indexer_flag':
      return {
        ...base,
        indexerFlags: [readRequiredStringField(spec.fields, ['value'], context, spec.name)],
      };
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

  throw error(500, `Unsupported normalized condition type: ${normalizedType}`);
}
