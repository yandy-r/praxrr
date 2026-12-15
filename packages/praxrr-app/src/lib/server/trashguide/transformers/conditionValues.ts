/**
 * TRaSH custom format condition values.
 *
 * TRaSH JSON stores enum conditions as the Arr API's numeric ids (`"value": 8`). The ids are
 * Arr-specific, so each one is mapped to the condition name that sync and the simulator
 * understand, using the table for the custom format's own arr_type. A value that is not a whole
 * number is already a name and is kept as is.
 */

import { getLanguageNameById, INDEXER_FLAGS } from '#sync/mappings.ts';
import type { TrashGuideSupportedArrType } from '../types.ts';

type IdNameTable = Readonly<Record<number, string>>;

// Radarr QualitySource enum.
const RADARR_SOURCES: IdNameTable = {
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

// Sonarr QualitySource enum (numbered differently from Radarr).
const SONARR_SOURCES: IdNameTable = {
  0: 'unknown',
  1: 'television',
  2: 'television_raw',
  3: 'webdl',
  4: 'webrip',
  5: 'dvd',
  6: 'bluray',
  7: 'bluray_raw',
};

export const SOURCE_NAMES_BY_ID: Readonly<Record<TrashGuideSupportedArrType, IdNameTable>> = {
  radarr: RADARR_SOURCES,
  sonarr: SONARR_SOURCES,
};

// Resolution enum (pixel heights; same ids in Radarr and Sonarr).
export const RESOLUTION_NAMES_BY_ID: IdNameTable = {
  0: 'unknown',
  360: '360p',
  480: '480p',
  540: '540p',
  576: '576p',
  720: '720p',
  1080: '1080p',
  2160: '2160p',
};

// Radarr QualityModifier enum (Sonarr has no quality modifier condition).
export const QUALITY_MODIFIER_NAMES_BY_ID: IdNameTable = {
  0: 'none',
  1: 'regional',
  2: 'screener',
  3: 'rawhd',
  4: 'brdisk',
  5: 'remux',
};

// Sonarr ReleaseType enum (Radarr has no release type condition).
export const RELEASE_TYPE_NAMES_BY_ID: IdNameTable = {
  0: 'unknown',
  1: 'single_episode',
  2: 'multi_episode',
  3: 'season_pack',
};

function parseEnumId(value: string): number | null {
  return /^-?\d+$/.test(value) ? Number(value) : null;
}

function resolveFromTable(value: string, table: IdNameTable): string {
  const id = parseEnumId(value);
  if (id === null) {
    return value;
  }
  return Object.hasOwn(table, id) ? table[id] : value;
}

export function resolveSourceValue(value: string, arrType: TrashGuideSupportedArrType): string {
  return resolveFromTable(value, SOURCE_NAMES_BY_ID[arrType]);
}

export function resolveResolutionValue(value: string): string {
  return resolveFromTable(value, RESOLUTION_NAMES_BY_ID);
}

export function resolveQualityModifierValue(value: string): string {
  return resolveFromTable(value, QUALITY_MODIFIER_NAMES_BY_ID);
}

export function resolveReleaseTypeValue(value: string): string {
  return resolveFromTable(value, RELEASE_TYPE_NAMES_BY_ID);
}

export function resolveLanguageValue(value: string, arrType: TrashGuideSupportedArrType): string {
  const id = parseEnumId(value);
  if (id === null) {
    return value;
  }
  return getLanguageNameById(id, arrType) ?? value;
}

export function resolveIndexerFlagValue(value: string, arrType: TrashGuideSupportedArrType): string {
  const id = parseEnumId(value);
  if (id === null) {
    return value;
  }
  const flags: Readonly<Record<string, number>> = INDEXER_FLAGS[arrType];
  const match = Object.entries(flags).find(([, flagId]) => flagId === id);
  return match?.[0] ?? value;
}
