/**
 * Custom Format condition transformer
 * Transforms a single PCD condition to arr API specification format
 */

import {
  type SyncArrType,
  getSource,
  getResolution,
  getIndexerFlag,
  getQualityModifier,
  getReleaseType,
  getLanguage,
} from '../mappings.ts';
import type { ArrCustomFormatSpecification, ConditionTransformResult, PcdCondition } from './transformerTypes.ts';

const CONDITION_IMPLEMENTATIONS: Record<string, string> = {
  release_title: 'ReleaseTitleSpecification',
  release_group: 'ReleaseGroupSpecification',
  edition: 'EditionSpecification',
  source: 'SourceSpecification',
  resolution: 'ResolutionSpecification',
  indexer_flag: 'IndexerFlagSpecification',
  quality_modifier: 'QualityModifierSpecification',
  size: 'SizeSpecification',
  language: 'LanguageSpecification',
  release_type: 'ReleaseTypeSpecification',
  year: 'YearSpecification',
};

const LIDARR_SUPPORTED_CONDITION_TYPES = new Set<string>(['release_title', 'release_group', 'indexer_flag', 'size']);

const ARR_DISPLAY_NAMES: Record<SyncArrType, string> = {
  radarr: 'Radarr',
  sonarr: 'Sonarr',
  lidarr: 'Lidarr',
};

function arrDisplayName(arrType: SyncArrType): string {
  return ARR_DISPLAY_NAMES[arrType];
}

/**
 * Transform a single condition to arr API specification format
 * Returns null if the condition should be skipped for this arr type
 */
export function transformCondition(condition: PcdCondition, arrType: SyncArrType): ConditionTransformResult {
  // Skip conditions not applicable to this arr type
  if (condition.arrType !== 'all' && condition.arrType !== arrType) {
    return { specification: null, skipReason: null };
  }

  if (arrType === 'lidarr' && !LIDARR_SUPPORTED_CONDITION_TYPES.has(condition.type)) {
    return {
      specification: null,
      skipReason: `Condition type "${condition.type}" is not supported by Lidarr custom formats`,
    };
  }

  // Quality modifier is Radarr-only
  if (condition.type === 'quality_modifier' && arrType === 'sonarr') {
    return { specification: null, skipReason: null };
  }

  // Release type is Sonarr-only
  if (condition.type === 'release_type' && arrType === 'radarr') {
    return { specification: null, skipReason: null };
  }

  const implementation = CONDITION_IMPLEMENTATIONS[condition.type];
  if (!implementation) {
    return { specification: null, skipReason: `Unknown condition type "${condition.type}"` };
  }

  const spec: ArrCustomFormatSpecification = {
    name: condition.name,
    implementation,
    negate: condition.negate,
    required: condition.required,
    fields: [],
  };

  switch (condition.type) {
    case 'release_title':
    case 'release_group':
    case 'edition': {
      // Pattern-based conditions use the regex pattern
      const pattern = condition.patterns?.[0]?.pattern;
      if (!pattern) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing regex pattern data`,
        };
      }
      spec.fields = [{ name: 'value', value: pattern }];
      break;
    }

    case 'source': {
      const source = condition.sources?.[0];
      if (!source) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing source data`,
        };
      }
      const sourceValue = getSource(source, arrType);
      if (sourceValue === null) {
        return {
          specification: null,
          skipReason: `Source "${source}" is not supported by ${arrDisplayName(arrType)}`,
        };
      }
      spec.fields = [{ name: 'value', value: sourceValue }];
      break;
    }

    case 'resolution': {
      const resolution = condition.resolutions?.[0];
      if (!resolution) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing resolution data`,
        };
      }
      spec.fields = [{ name: 'value', value: getResolution(resolution) }];
      break;
    }

    case 'indexer_flag': {
      const flag = condition.indexerFlags?.[0];
      if (!flag) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing indexer flag data`,
        };
      }
      const flagValue = getIndexerFlag(flag, arrType);
      if (flagValue === null) {
        return {
          specification: null,
          skipReason: `Indexer flag "${flag}" is not supported by ${arrDisplayName(arrType)}`,
        };
      }
      spec.fields = [{ name: 'value', value: flagValue }];
      break;
    }

    case 'quality_modifier': {
      const modifier = condition.qualityModifiers?.[0];
      if (!modifier) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing quality modifier data`,
        };
      }
      spec.fields = [{ name: 'value', value: getQualityModifier(modifier) }];
      break;
    }

    case 'release_type': {
      const releaseType = condition.releaseTypes?.[0];
      if (!releaseType) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing release type data`,
        };
      }
      spec.fields = [{ name: 'value', value: getReleaseType(releaseType) }];
      break;
    }

    case 'size': {
      const size = condition.size;
      if (!size) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing size bounds`,
        };
      }
      spec.fields = [
        { name: 'min', value: size.minBytes ?? 0 },
        { name: 'max', value: size.maxBytes ?? 0 },
      ];
      break;
    }

    case 'year': {
      const years = condition.years;
      if (!years) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing year bounds`,
        };
      }
      spec.fields = [
        { name: 'min', value: years.minYear ?? 0 },
        { name: 'max', value: years.maxYear ?? 0 },
      ];
      break;
    }

    case 'language': {
      const lang = condition.languages?.[0];
      if (!lang) {
        return {
          specification: null,
          skipReason: `Condition "${condition.name}" is missing language data`,
        };
      }
      const langData = getLanguage(lang.name, arrType);
      spec.fields = [{ name: 'value', value: langData.id }];
      if (lang.except) {
        spec.fields.push({ name: 'exceptLanguage', value: true });
      }
      break;
    }

    default:
      return { specification: null, skipReason: `Condition type "${condition.type}" is unsupported` };
  }

  return { specification: spec, skipReason: null };
}
