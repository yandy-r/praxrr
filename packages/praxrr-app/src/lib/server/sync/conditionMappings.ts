/**
 * Arr API condition value mappings (indexer flags, sources, modifiers, release types, resolutions).
 * Per-Arr tables are intentionally kept separate; do not merge sibling Arr mappings.
 */

import { type MappedSyncArrType, requireMappedSyncArrType, type SyncArrType } from './mappingArrType.ts';

export const INDEXER_FLAGS = {
  radarr: {
    freeleech: 1,
    halfleech: 2,
    double_upload: 4,
    internal: 32,
    scene: 128,
    freeleech_75: 256,
    freeleech_25: 512,
    nuked: 2048,
    ptp_golden: 8,
    ptp_approved: 16,
  },
  sonarr: {
    freeleech: 1,
    halfleech: 2,
    double_upload: 4,
    internal: 8,
    scene: 16,
    freeleech_75: 32,
    freeleech_25: 64,
    nuked: 128,
  },
  lidarr: {
    freeleech: 1,
    halfleech: 2,
    double_upload: 4,
    internal: 8,
    scene: 16,
    freeleech_75: 32,
    freeleech_25: 64,
  },
} as const;

const SOURCES = {
  radarr: {
    cam: 1,
    telesync: 2,
    telecine: 3,
    workprint: 4,
    dvd: 5,
    tv: 6,
    web_dl: 7,
    webrip: 8,
    bluray: 9,
  },
  sonarr: {
    television: 1,
    television_raw: 2,
    web_dl: 3,
    webrip: 4,
    dvd: 5,
    bluray: 6,
    bluray_raw: 7,
  },
  lidarr: {
    television: 1,
    television_raw: 2,
    web_dl: 3,
    webrip: 4,
    dvd: 5,
    bluray: 6,
    bluray_raw: 7,
  },
} as const;

const QUALITY_MODIFIERS = {
  none: 0,
  regional: 1,
  screener: 2,
  rawhd: 3,
  brdisk: 4,
  remux: 5,
} as const;

const RELEASE_TYPES = {
  none: 0,
  single_episode: 1,
  multi_episode: 2,
  season_pack: 3,
} as const;

const RESOLUTIONS: Record<string, number> = {
  '360p': 360,
  '480p': 480,
  '540p': 540,
  '576p': 576,
  '720p': 720,
  '1080p': 1080,
  '2160p': 2160,
};

const SOURCE_ALIASES: Record<MappedSyncArrType, Record<string, string>> = {
  radarr: {
    // YAML uses "television", Radarr API uses "tv"
    television: 'tv',
    hdtv: 'tv',
    // Common variations
    webdl: 'web_dl',
    'web-dl': 'web_dl',
    web: 'web_dl',
    web_rip: 'webrip',
    'web-rip': 'webrip',
  },
  sonarr: {
    // Sonarr uses "television" directly, but add common aliases
    hdtv: 'television',
    tv: 'television',
    webdl: 'web_dl',
    'web-dl': 'web_dl',
    web: 'web_dl',
    web_rip: 'webrip',
    'web-rip': 'webrip',
  },
  lidarr: {
    hdtv: 'television',
    tv: 'television',
    webdl: 'web_dl',
    'web-dl': 'web_dl',
    web: 'web_dl',
    web_rip: 'webrip',
    'web-rip': 'webrip',
  },
};

/**
 * Get indexer flag value for the target Arr, or null when that Arr does not define the flag.
 * Callers must skip the condition on null; sending 0 would silently change its meaning.
 */
export function getIndexerFlag(flag: string, arrType: SyncArrType): number | null {
  const mappedArrType = requireMappedSyncArrType(arrType);
  const flags: Readonly<Record<string, number>> = INDEXER_FLAGS[mappedArrType];
  return Object.hasOwn(flags, flag.toLowerCase()) ? flags[flag.toLowerCase()] : null;
}

/**
 * Normalize source name using aliases
 */
function normalizeSourceName(source: string, arrType: MappedSyncArrType): string {
  const normalized = source.toLowerCase().replace(/ /g, '_').replace(/-/g, '_');
  return SOURCE_ALIASES[arrType][normalized] ?? normalized;
}

/**
 * Get source value for the target Arr, or null when that Arr does not define the source.
 * Callers must skip the condition on null; sending 0 would silently change its meaning.
 */
export function getSource(source: string, arrType: SyncArrType): number | null {
  const mappedArrType = requireMappedSyncArrType(arrType);
  const normalizedSource = normalizeSourceName(source, mappedArrType);
  const sources: Readonly<Record<string, number>> = SOURCES[mappedArrType];
  return Object.hasOwn(sources, normalizedSource) ? sources[normalizedSource] : null;
}

/**
 * Get resolution value
 */
export function getResolution(resolution: string): number {
  return RESOLUTIONS[resolution.toLowerCase()] ?? 0;
}

/**
 * Get quality modifier value (Radarr only)
 */
export function getQualityModifier(modifier: string): number {
  return QUALITY_MODIFIERS[modifier.toLowerCase() as keyof typeof QUALITY_MODIFIERS] ?? 0;
}

/**
 * Get release type value (Sonarr only)
 */
export function getReleaseType(releaseType: string): number {
  return RELEASE_TYPES[releaseType.toLowerCase() as keyof typeof RELEASE_TYPES] ?? 0;
}
