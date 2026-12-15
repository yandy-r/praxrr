/**
 * Arr Client Types
 *
 * Barrel re-exporting the per-domain type modules under ./types/.
 */

export type {
  ArrCommand,
  ArrType,
  CustomFormatRef,
  QualityProfileFormatItem,
  RenamePreviewItem,
  ScoreBreakdownItem,
} from './types/common.ts';
export type {
  RadarrCollection,
  RadarrImportList,
  RadarrMovie,
  RadarrMovieFile,
  RadarrQualityProfile,
  RadarrQueueItem,
  RadarrRelease,
  RadarrTag,
} from './types/radarr.ts';
export type {
  SonarrEpisode,
  SonarrEpisodeFile,
  SonarrImportList,
  SonarrRelease,
  SonarrSeason,
  SonarrSeries,
} from './types/sonarr.ts';
export type {
  LidarrAlbum,
  LidarrArtist,
  LidarrImportList,
  LidarrMetadataProfile,
  LidarrMetadataProfileCreatePayload,
  LidarrMetadataProfileGetResponse,
  LidarrMetadataProfileListResponse,
  LidarrMetadataProfileSchema,
  LidarrMetadataProfileUpdatePayload,
  LidarrProfileJoinResult,
  LidarrProfileLookup,
  LidarrProfileLookupItem,
  LidarrProfilePrimaryAlbumTypeItem,
  LidarrProfileReleaseStatusItem,
  LidarrProfileSecondaryAlbumTypeItem,
  LidarrRelease,
  LidarrRootFolder,
} from './types/lidarr.ts';
export type {
  LidarrLibraryItem,
  RadarrLibraryItem,
  SonarrEpisodeItem,
  SonarrLibraryItem,
  SonarrSeasonItem,
} from './types/library.ts';
export type {
  ArrCustomFormat,
  ArrDelayProfile,
  ArrLanguage,
  ArrMediaManagementConfig,
  ArrNamingConfig,
  ArrPropersAndRepacks,
  ArrQualityDefinition,
  ArrQualityProfileItem,
  ArrQualityProfilePayload,
  ArrTag,
  LidarrNamingConfig,
  RadarrNamingConfig,
  SonarrNamingConfig,
} from './types/config.ts';
export type { ArrLogFile, ArrLogParams, ArrLogResponse, ArrSystemStatus } from './types/system.ts';
