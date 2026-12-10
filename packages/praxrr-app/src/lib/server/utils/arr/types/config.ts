/**
 * Arr Client Types: config, naming, quality and custom format payloads
 */

import type { QualityProfileFormatItem } from './common.ts';

/**
 * Delay profile from /api/v3/delayprofile
 * Schema is identical for Radarr and Sonarr
 */
export interface ArrDelayProfile {
  id: number;
  enableUsenet: boolean;
  enableTorrent: boolean;
  preferredProtocol: string; // 'usenet' | 'torrent' | 'unknown'
  usenetDelay: number;
  torrentDelay: number;
  bypassIfHighestQuality: boolean;
  bypassIfAboveCustomFormatScore: boolean;
  minimumCustomFormatScore: number;
  order: number;
  tags: number[] | null;
}

/**
 * Tag from /api/v3/tag (shared across arr apps)
 */
export interface ArrTag {
  id: number;
  label: string;
}

/**
 * Propers and repacks download preference
 * Shared between Radarr and Sonarr
 * API values: doNotPrefer, preferAndUpgrade, doNotUpgrade
 */
export type ArrPropersAndRepacks = 'doNotPrefer' | 'preferAndUpgrade' | 'doNotUpgrade';

/**
 * Media management config from /api/v3/config/mediamanagement
 * Only includes fields we care about syncing - the full response has many more fields
 * We GET the full config, modify these fields, and PUT the whole thing back
 */
export interface ArrMediaManagementConfig {
  id: number;
  downloadPropersAndRepacks: ArrPropersAndRepacks;
  enableMediaInfo: boolean;
  // The API returns many more fields - we preserve them when updating
  [key: string]: unknown;
}

/**
 * Radarr colon replacement format (string enum)
 */
type RadarrColonReplacementFormat = 'delete' | 'dash' | 'spaceDash' | 'spaceDashSpace' | 'smart';

/**
 * Radarr naming config from /api/v3/config/naming
 */
export interface RadarrNamingConfig {
  id: number;
  renameMovies: boolean;
  replaceIllegalCharacters: boolean;
  colonReplacementFormat: RadarrColonReplacementFormat;
  standardMovieFormat: string | null;
  movieFolderFormat: string | null;
  [key: string]: unknown;
}

/**
 * Sonarr naming config from /api/v3/config/naming
 * Note: colonReplacementFormat and multiEpisodeStyle are integers, not strings
 */
export interface SonarrNamingConfig {
  id: number;
  renameEpisodes: boolean;
  replaceIllegalCharacters: boolean;
  colonReplacementFormat: number;
  customColonReplacementFormat: string | null;
  multiEpisodeStyle: number;
  standardEpisodeFormat: string | null;
  dailyEpisodeFormat: string | null;
  animeEpisodeFormat: string | null;
  seriesFolderFormat: string | null;
  seasonFolderFormat: string | null;
  specialsFolderFormat: string | null;
  [key: string]: unknown;
}

/**
 * Lidarr naming config from /api/v1/config/naming
 * Note: colonReplacementFormat is an integer, like Sonarr
 * Lidarr uses track/artist/album naming instead of episode/series naming
 */
export interface LidarrNamingConfig {
  id: number;
  renameTracks: boolean;
  replaceIllegalCharacters: boolean;
  colonReplacementFormat: number;
  standardTrackFormat: string | null;
  multiDiscTrackFormat: string | null;
  artistFolderFormat: string | null;
  [key: string]: unknown;
}

/**
 * Union type for naming config (varies by arr type)
 */
export type ArrNamingConfig = RadarrNamingConfig | SonarrNamingConfig | LidarrNamingConfig;

/**
 * Quality info within a quality definition
 */
interface ArrQuality {
  id: number;
  name: string | null;
  source?: string;
  resolution?: number;
}

/**
 * Quality definition from /api/v3/qualitydefinition
 */
export interface ArrQualityDefinition {
  id: number;
  quality: ArrQuality;
  title: string | null;
  weight: number;
  minSize: number | null;
  maxSize: number | null;
  preferredSize: number | null;
}

/**
 * Custom format specification field
 */
interface ArrSpecificationField {
  name: string;
  value: unknown;
}

/**
 * Custom format specification (condition)
 */
interface ArrCustomFormatSpecification {
  name: string;
  implementation: string;
  negate: boolean;
  required: boolean;
  fields: ArrSpecificationField[];
}

/**
 * Custom format from /api/v3/customformat
 */
export interface ArrCustomFormat {
  id?: number;
  name: string;
  includeCustomFormatWhenRenaming?: boolean;
  specifications: ArrCustomFormatSpecification[];
}

/**
 * Quality item within a quality profile
 */
export interface ArrQualityProfileItem {
  quality?: {
    id: number;
    name: string;
    source?: string;
    resolution?: number;
  };
  items: ArrQualityProfileItem[];
  allowed: boolean;
  id?: number;
  name?: string;
}

/**
 * Language setting for quality profile
 */
export interface ArrLanguage {
  id: number;
  name: string;
}

/**
 * Quality profile for create/update operations
 */
export interface ArrQualityProfilePayload {
  id?: number;
  name: string;
  items: ArrQualityProfileItem[];
  language?: ArrLanguage; // Radarr only - Sonarr uses custom formats for language filtering
  upgradeAllowed: boolean;
  cutoff: number;
  minFormatScore: number;
  cutoffFormatScore: number;
  minUpgradeFormatScore: number;
  formatItems: QualityProfileFormatItem[];
}
