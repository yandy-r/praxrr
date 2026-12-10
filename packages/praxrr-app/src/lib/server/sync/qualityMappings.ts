/**
 * Arr API quality definitions and quality-name mappings.
 * Per-Arr tables are intentionally kept separate; do not merge sibling Arr mappings.
 */

import { type MappedSyncArrType, requireMappedSyncArrType, type SyncArrType } from './mappingArrType.ts';

export interface QualityDefinition {
  id: number;
  name: string;
  source: string;
  resolution: number;
}

export const QUALITIES: Record<MappedSyncArrType, Record<string, QualityDefinition>> = {
  radarr: {
    Unknown: { id: 0, name: 'Unknown', source: 'unknown', resolution: 0 },
    SDTV: { id: 1, name: 'SDTV', source: 'tv', resolution: 480 },
    DVD: { id: 2, name: 'DVD', source: 'dvd', resolution: 480 },
    'WEBDL-1080p': { id: 3, name: 'WEBDL-1080p', source: 'webdl', resolution: 1080 },
    'HDTV-720p': { id: 4, name: 'HDTV-720p', source: 'tv', resolution: 720 },
    'WEBDL-720p': { id: 5, name: 'WEBDL-720p', source: 'webdl', resolution: 720 },
    'Bluray-720p': { id: 6, name: 'Bluray-720p', source: 'bluray', resolution: 720 },
    'Bluray-1080p': { id: 7, name: 'Bluray-1080p', source: 'bluray', resolution: 1080 },
    'WEBDL-480p': { id: 8, name: 'WEBDL-480p', source: 'webdl', resolution: 480 },
    'HDTV-1080p': { id: 9, name: 'HDTV-1080p', source: 'tv', resolution: 1080 },
    'Raw-HD': { id: 10, name: 'Raw-HD', source: 'tv', resolution: 1080 },
    'WEBRip-480p': { id: 12, name: 'WEBRip-480p', source: 'webrip', resolution: 480 },
    'WEBRip-720p': { id: 14, name: 'WEBRip-720p', source: 'webrip', resolution: 720 },
    'WEBRip-1080p': { id: 15, name: 'WEBRip-1080p', source: 'webrip', resolution: 1080 },
    'HDTV-2160p': { id: 16, name: 'HDTV-2160p', source: 'tv', resolution: 2160 },
    'WEBRip-2160p': { id: 17, name: 'WEBRip-2160p', source: 'webrip', resolution: 2160 },
    'WEBDL-2160p': { id: 18, name: 'WEBDL-2160p', source: 'webdl', resolution: 2160 },
    'Bluray-2160p': { id: 19, name: 'Bluray-2160p', source: 'bluray', resolution: 2160 },
    'Bluray-480p': { id: 20, name: 'Bluray-480p', source: 'bluray', resolution: 480 },
    'Bluray-576p': { id: 21, name: 'Bluray-576p', source: 'bluray', resolution: 576 },
    'BR-DISK': { id: 22, name: 'BR-DISK', source: 'bluray', resolution: 1080 },
    'DVD-R': { id: 23, name: 'DVD-R', source: 'dvd', resolution: 480 },
    WORKPRINT: { id: 24, name: 'WORKPRINT', source: 'workprint', resolution: 0 },
    CAM: { id: 25, name: 'CAM', source: 'cam', resolution: 0 },
    TELESYNC: { id: 26, name: 'TELESYNC', source: 'telesync', resolution: 0 },
    TELECINE: { id: 27, name: 'TELECINE', source: 'telecine', resolution: 0 },
    DVDSCR: { id: 28, name: 'DVDSCR', source: 'dvd', resolution: 480 },
    REGIONAL: { id: 29, name: 'REGIONAL', source: 'dvd', resolution: 480 },
    'Remux-1080p': { id: 30, name: 'Remux-1080p', source: 'bluray', resolution: 1080 },
    'Remux-2160p': { id: 31, name: 'Remux-2160p', source: 'bluray', resolution: 2160 },
  },
  sonarr: {
    Unknown: { id: 0, name: 'Unknown', source: 'unknown', resolution: 0 },
    SDTV: { id: 1, name: 'SDTV', source: 'television', resolution: 480 },
    DVD: { id: 2, name: 'DVD', source: 'dvd', resolution: 480 },
    'WEBDL-1080p': { id: 3, name: 'WEBDL-1080p', source: 'web', resolution: 1080 },
    'HDTV-720p': { id: 4, name: 'HDTV-720p', source: 'television', resolution: 720 },
    'WEBDL-720p': { id: 5, name: 'WEBDL-720p', source: 'web', resolution: 720 },
    'Bluray-720p': { id: 6, name: 'Bluray-720p', source: 'bluray', resolution: 720 },
    'Bluray-1080p': { id: 7, name: 'Bluray-1080p', source: 'bluray', resolution: 1080 },
    'WEBDL-480p': { id: 8, name: 'WEBDL-480p', source: 'web', resolution: 480 },
    'HDTV-1080p': { id: 9, name: 'HDTV-1080p', source: 'television', resolution: 1080 },
    'Raw-HD': { id: 10, name: 'Raw-HD', source: 'televisionRaw', resolution: 1080 },
    'WEBRip-480p': { id: 12, name: 'WEBRip-480p', source: 'webRip', resolution: 480 },
    'Bluray-480p': { id: 13, name: 'Bluray-480p', source: 'bluray', resolution: 480 },
    'WEBRip-720p': { id: 14, name: 'WEBRip-720p', source: 'webRip', resolution: 720 },
    'WEBRip-1080p': { id: 15, name: 'WEBRip-1080p', source: 'webRip', resolution: 1080 },
    'HDTV-2160p': { id: 16, name: 'HDTV-2160p', source: 'television', resolution: 2160 },
    'WEBRip-2160p': { id: 17, name: 'WEBRip-2160p', source: 'webRip', resolution: 2160 },
    'WEBDL-2160p': { id: 18, name: 'WEBDL-2160p', source: 'web', resolution: 2160 },
    'Bluray-2160p': { id: 19, name: 'Bluray-2160p', source: 'bluray', resolution: 2160 },
    'Bluray-1080p Remux': {
      id: 20,
      name: 'Bluray-1080p Remux',
      source: 'blurayRaw',
      resolution: 1080,
    },
    'Bluray-2160p Remux': {
      id: 21,
      name: 'Bluray-2160p Remux',
      source: 'blurayRaw',
      resolution: 2160,
    },
    'Bluray-576p': { id: 22, name: 'Bluray-576p', source: 'bluray', resolution: 576 },
  },
  lidarr: {
    Unknown: { id: 0, name: 'Unknown', source: 'audio', resolution: 0 },
    'MP3-192': { id: 1, name: 'MP3-192', source: 'audio', resolution: 0 },
    'MP3-VBR-V0': { id: 2, name: 'MP3-VBR-V0', source: 'audio', resolution: 0 },
    'MP3-256': { id: 3, name: 'MP3-256', source: 'audio', resolution: 0 },
    'MP3-320': { id: 4, name: 'MP3-320', source: 'audio', resolution: 0 },
    'MP3-160': { id: 5, name: 'MP3-160', source: 'audio', resolution: 0 },
    FLAC: { id: 6, name: 'FLAC', source: 'audio', resolution: 0 },
    ALAC: { id: 7, name: 'ALAC', source: 'audio', resolution: 0 },
    'MP3-VBR-V2': { id: 8, name: 'MP3-VBR-V2', source: 'audio', resolution: 0 },
    'AAC-192': { id: 9, name: 'AAC-192', source: 'audio', resolution: 0 },
    'AAC-256': { id: 10, name: 'AAC-256', source: 'audio', resolution: 0 },
    'AAC-320': { id: 11, name: 'AAC-320', source: 'audio', resolution: 0 },
    'AAC-VBR': { id: 12, name: 'AAC-VBR', source: 'audio', resolution: 0 },
    WAV: { id: 13, name: 'WAV', source: 'audio', resolution: 0 },
    'OGG Vorbis Q10': { id: 14, name: 'OGG Vorbis Q10', source: 'audio', resolution: 0 },
    'OGG Vorbis Q9': { id: 15, name: 'OGG Vorbis Q9', source: 'audio', resolution: 0 },
    'OGG Vorbis Q8': { id: 16, name: 'OGG Vorbis Q8', source: 'audio', resolution: 0 },
    'OGG Vorbis Q7': { id: 17, name: 'OGG Vorbis Q7', source: 'audio', resolution: 0 },
    'OGG Vorbis Q6': { id: 18, name: 'OGG Vorbis Q6', source: 'audio', resolution: 0 },
    'OGG Vorbis Q5': { id: 19, name: 'OGG Vorbis Q5', source: 'audio', resolution: 0 },
    WMA: { id: 20, name: 'WMA', source: 'audio', resolution: 0 },
    'FLAC 24bit': { id: 21, name: 'FLAC 24bit', source: 'audio', resolution: 0 },
    'MP3-128': { id: 22, name: 'MP3-128', source: 'audio', resolution: 0 },
    'MP3-96': { id: 23, name: 'MP3-96', source: 'audio', resolution: 0 },
    'MP3-80': { id: 24, name: 'MP3-80', source: 'audio', resolution: 0 },
    'MP3-64': { id: 25, name: 'MP3-64', source: 'audio', resolution: 0 },
    'MP3-56': { id: 26, name: 'MP3-56', source: 'audio', resolution: 0 },
    'MP3-48': { id: 27, name: 'MP3-48', source: 'audio', resolution: 0 },
    'MP3-40': { id: 28, name: 'MP3-40', source: 'audio', resolution: 0 },
    'MP3-32': { id: 29, name: 'MP3-32', source: 'audio', resolution: 0 },
    'MP3-24': { id: 30, name: 'MP3-24', source: 'audio', resolution: 0 },
    'MP3-16': { id: 31, name: 'MP3-16', source: 'audio', resolution: 0 },
    'MP3-8': { id: 32, name: 'MP3-8', source: 'audio', resolution: 0 },
    'MP3-112': { id: 33, name: 'MP3-112', source: 'audio', resolution: 0 },
    'MP3-224': { id: 34, name: 'MP3-224', source: 'audio', resolution: 0 },
    APE: { id: 35, name: 'APE', source: 'audio', resolution: 0 },
    WavPack: { id: 36, name: 'WavPack', source: 'audio', resolution: 0 },
    'ALAC 24bit': { id: 37, name: 'ALAC 24bit', source: 'audio', resolution: 0 },
  },
};

/**
 * Maps quality names between PCD and arr API formats
 * Handles Remux naming differences and alternate spellings
 */
const REMUX_MAPPINGS: Record<MappedSyncArrType, Record<string, string>> = {
  sonarr: {
    'Remux-1080p': 'Bluray-1080p Remux',
    'Remux-2160p': 'Bluray-2160p Remux',
  },
  radarr: {
    'Remux-1080p': 'Remux-1080p',
    'Remux-2160p': 'Remux-2160p',
  },
  lidarr: {},
};

const ALTERNATE_QUALITY_NAMES: Record<string, string> = {
  'BR-Disk': 'BR-DISK',
  BRDISK: 'BR-DISK',
  BR_DISK: 'BR-DISK',
  'BLURAY-DISK': 'BR-DISK',
  BLURAY_DISK: 'BR-DISK',
  BLURAYDISK: 'BR-DISK',
  Telecine: 'TELECINE',
  TeleCine: 'TELECINE',
  Telesync: 'TELESYNC',
  TeleSync: 'TELESYNC',
};

/**
 * Map a quality name to the arr API format
 */
export function mapQualityName(name: string, arrType: SyncArrType): string {
  if (!name) return name;
  const mappedArrType = requireMappedSyncArrType(arrType);

  // Check remux mappings first
  if (REMUX_MAPPINGS[mappedArrType][name]) {
    return REMUX_MAPPINGS[mappedArrType][name];
  }

  // Check alternate spellings
  const normalized = name.toUpperCase().replace(/-/g, '').replace(/_/g, '');
  for (const [alt, standard] of Object.entries(ALTERNATE_QUALITY_NAMES)) {
    if (normalized === alt.toUpperCase().replace(/-/g, '').replace(/_/g, '')) {
      return standard;
    }
  }

  return name;
}

/**
 * Get quality definition
 */
export function getQuality(name: string, arrType: SyncArrType): QualityDefinition | undefined {
  const mappedArrType = requireMappedSyncArrType(arrType);
  const mappedName = mapQualityName(name, mappedArrType);
  return QUALITIES[mappedArrType][mappedName];
}

/**
 * Get all qualities for an arr type
 */
export function getAllQualities(arrType: SyncArrType): Record<string, QualityDefinition> {
  const mappedArrType = requireMappedSyncArrType(arrType);
  return QUALITIES[mappedArrType];
}
