import type { QualityDefinitionEntry } from '#shared/pcd/display.ts';

// Resolution grouping for quality definitions UI
export type ResolutionGroup = 'SD' | '720p' | '1080p' | '2160p' | 'Prereleases' | 'Other';

export const RESOLUTION_GROUP_ORDER: ResolutionGroup[] = ['2160p', '1080p', '720p', 'SD', 'Prereleases', 'Other'];

export const RESOLUTION_GROUP_LABELS: Record<ResolutionGroup, string> = {
  '2160p': '4K Ultra HD (2160p)',
  '1080p': 'Full HD (1080p)',
  '720p': 'HD (720p)',
  SD: 'Standard Definition (SD)',
  Prereleases: 'Prereleases',
  Other: 'Other',
};

const PRERELEASE_QUALITIES = ['cam', 'dvdscr', 'regional', 'telecine', 'telesync', 'workprint'];
const OTHER_QUALITIES = ['raw-hd', 'unknown'];

export function getResolutionGroup(qualityName: string): ResolutionGroup {
  const name = qualityName.toLowerCase();
  if (PRERELEASE_QUALITIES.some((q) => name === q || name.includes(q))) return 'Prereleases';
  if (OTHER_QUALITIES.some((q) => name === q || name.includes(q))) return 'Other';
  if (name.includes('2160') || name.includes('4k') || name.includes('uhd')) return '2160p';
  if (name.includes('1080')) return '1080p';
  if (name.includes('720')) return '720p';
  return 'SD';
}

export function normalizeQualityName(value: string): string {
  return value.trim().toLowerCase();
}

export function isQualityMapped(value: string, availableSet: Set<string>): boolean {
  return availableSet.has(normalizeQualityName(value));
}

// Unit options with conversion multipliers (base unit is MB/min)
export interface UnitOption {
  id: string;
  label: string;
  short: string;
  multiplier: number;
}

export const RADARR_UNITS: UnitOption[] = [
  { id: 'mb-min', label: 'MB per minute', short: 'MB/m', multiplier: 1 },
  { id: 'gb-hr', label: 'GB per hour', short: 'GB/h', multiplier: 60 / 1024 },
  { id: 'gb-90', label: 'GB per 90 min', short: 'GB/90m', multiplier: 90 / 1024 },
  { id: 'gb-2hr', label: 'GB per 2 hours', short: 'GB/2h', multiplier: 120 / 1024 },
];

export const SONARR_UNITS: UnitOption[] = [
  { id: 'mb-min', label: 'MB per minute', short: 'MB/m', multiplier: 1 },
  { id: 'mb-30', label: 'MB per 30 min', short: 'MB/30m', multiplier: 30 },
  { id: 'gb-45', label: 'GB per 45 min', short: 'GB/45m', multiplier: 45 / 1024 },
  { id: 'gb-hr', label: 'GB per hour', short: 'GB/h', multiplier: 60 / 1024 },
];

// Group definitions by resolution
export interface QualityGroup {
  resolution: ResolutionGroup;
  label: string;
  entries: QualityDefinitionEntry[];
}
