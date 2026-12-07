import { getArrAppMetadata, isArrAppType, type ArrAppType } from '#shared/arr/capabilities.ts';
import type { CustomFormatScoring } from '#shared/pcd/display.ts';
import type { PageData } from './$types';

// Scoring data shape
interface ScoringFormData {
  minimumScore: number;
  upgradeUntilScore: number;
  upgradeScoreIncrement: number;
  customFormatScores: Record<string, Record<string, number | null>>;
  customFormatEnabled: Record<string, Record<string, boolean>>;
  [key: string]: unknown;
}

export function buildInitialData(scoring: PageData['scoring']): ScoringFormData {
  if (!scoring) {
    return {
      minimumScore: 0,
      upgradeUntilScore: 0,
      upgradeScoreIncrement: 1,
      customFormatScores: {},
      customFormatEnabled: {},
    };
  }

  const scores: Record<string, Record<string, number | null>> = {};
  const enabled: Record<string, Record<string, boolean>> = {};

  scoring.customFormats.forEach((cf: CustomFormatScoring) => {
    scores[cf.name] = { ...cf.scores };
    enabled[cf.name] = {};
    scoring.arrTypes.forEach((arrType: string) => {
      enabled[cf.name][arrType] = scores[cf.name][arrType] !== null;
    });
  });

  return {
    minimumScore: scoring.minimum_custom_format_score,
    upgradeUntilScore: scoring.upgrade_until_score,
    upgradeScoreIncrement: scoring.upgrade_score_increment,
    customFormatScores: scores,
    customFormatEnabled: enabled,
  };
}

export type SortKey = 'name' | ArrAppType;
export type SortDirection = 'asc' | 'desc';

export function getArrSortKeys(arrTypes: string[]): ArrAppType[] {
  return arrTypes.filter((arrType): arrType is ArrAppType => isArrAppType(arrType));
}

export function getDefaultSortKey(arrTypes: string[]): SortKey {
  const keys = getArrSortKeys(arrTypes);
  if (keys.includes('radarr')) {
    return 'radarr';
  }
  return keys[0] ?? 'name';
}

export function createBuiltInGroups() {
  // Define built-in groups with their tags (order matters - first match wins)
  return [
    { name: 'Audio', key: 'audio' as const, tags: ['audio'], custom: false },
    { name: 'HDR/Colour', key: 'hdr' as const, tags: ['hdr', 'colour grade'], custom: false },
    {
      name: 'Release Group',
      key: 'release-group' as const,
      tags: ['release group', 'release groups'],
      custom: false,
    },
    {
      name: 'Release Group Tier',
      key: 'release-group-tier' as const,
      tags: ['release group tier', 'release group tiers'],
      custom: false,
    },
    {
      name: 'Streaming Service',
      key: 'streaming-service' as const,
      tags: ['streaming service'],
      custom: false,
    },
    { name: 'Codec', key: 'codec' as const, tags: ['codec'], custom: false },
    { name: 'Storage', key: 'storage' as const, tags: ['storage'], custom: false },
    { name: 'Source', key: 'source' as const, tags: ['source'], custom: false },
    {
      name: 'Resolution',
      key: 'resolution' as const,
      tags: ['sd', '480p', '576p', '720p', '1080p', '2160p', '4k', '8k', 'resolution'],
      custom: false,
    },
    { name: 'Indexer Flag', key: 'indexer-flag' as const, tags: ['flag'], custom: false },
    { name: 'Edition', key: 'edition' as const, tags: ['edition'], custom: false },
    {
      name: 'Enhancement',
      key: 'enhancement' as const,
      tags: ['enhancement', 'enhancements'],
      custom: false,
    },
    { name: 'Languages', key: 'languages' as const, tags: ['languages'], custom: false },
  ];
}

type IconCheckboxColor = 'accent' | 'blue' | 'green' | 'red' | 'neutral' | `#${string}` | `var(--${string})`;

export function getArrTypeLabel(arrType: string): string {
  return isArrAppType(arrType) ? getArrAppMetadata(arrType).label : arrType;
}

export function getArrTypeColor(arrType: string): IconCheckboxColor {
  return isArrAppType(arrType) ? getArrAppMetadata(arrType).conditionTargetCheckboxColor : '#3b82f6';
}

// Build custom format scores array for form submission
export function buildCustomFormatScoresArray(
  currentScores: Record<string, Record<string, number | null>>,
  initialScores: Record<string, Record<string, number | null>>
): Array<{
  customFormatName: string;
  arrType: string;
  score: number | null;
}> {
  const result: Array<{ customFormatName: string; arrType: string; score: number | null }> = [];

  for (const [cfName, arrTypeScores] of Object.entries(currentScores)) {
    const initialScoresForFormat = initialScores[cfName] || {};

    for (const [arrType, score] of Object.entries(arrTypeScores)) {
      // Only include if different from initial
      if (score !== initialScoresForFormat[arrType]) {
        result.push({ customFormatName: cfName, arrType, score });
      }
    }
  }

  return result;
}

export function sortFormats(
  formats: CustomFormatScoring[],
  scores: Record<string, Record<string, number | null>>,
  sortState: { key: SortKey; direction: SortDirection } | null
) {
  if (!sortState) return formats;

  const sorted = [...formats].sort((a, b) => {
    let aVal: string | number | null;
    let bVal: string | number | null;

    if (sortState.key === 'name') {
      aVal = a.name?.toLowerCase() || '';
      bVal = b.name?.toLowerCase() || '';
      return sortState.direction === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    } else {
      // Sort by score for selected Arr app.
      aVal = scores[a.name]?.[sortState.key] ?? null;
      bVal = scores[b.name]?.[sortState.key] ?? null;

      // Handle nulls - always put them at the end
      if (aVal === null && bVal === null) return 0;
      if (aVal === null) return 1;
      if (bVal === null) return -1;

      return sortState.direction === 'desc' ? bVal - aVal : aVal - bVal;
    }
  });

  return sorted;
}
