/**
 * Arr Client Types: Lidarr API payloads
 */

/**
 * Artist statistics from /api/v1/artist
 */
interface LidarrArtistStatistics {
  albumCount: number;
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
  percentOfTracks: number;
}

/**
 * Artist from /api/v1/artist
 */
export interface LidarrArtist {
  id: number;
  artistName?: string | null;
  foreignArtistId?: string | null;
  qualityProfileId: number;
  metadataProfileId: number;
  monitored: boolean;
  status?: string;
  added?: string;
  statistics?: LidarrArtistStatistics;
}

/**
 * Album statistics from /api/v1/album
 */
interface LidarrAlbumStatistics {
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
  percentOfTracks: number;
}

/**
 * Minimal artist payload nested in /api/v1/album responses
 */
interface LidarrAlbumArtistRef {
  id: number;
  artistName?: string | null;
  foreignArtistId?: string | null;
  qualityProfileId?: number;
}

/**
 * Album from /api/v1/album
 */
export interface LidarrAlbum {
  id: number;
  artistId: number;
  title?: string | null;
  profileId: number;
  monitored: boolean;
  albumType?: string | null;
  releaseDate?: string | null;
  artist?: LidarrAlbumArtistRef;
  statistics?: LidarrAlbumStatistics;
}

/**
 * Release from /api/v1/release (Lidarr)
 * Returned by interactive search endpoint
 */
export interface LidarrRelease {
  id?: number;
  guid?: string | null;
  title?: string | null;
  size?: number;
  indexer?: string | null;
  indexerId?: number;
  indexerFlags: number;
  quality?: {
    quality?: {
      id: number;
      name: string;
      source?: string;
      resolution?: number;
      modifier?: string;
    };
    revision?: {
      version: number;
      real: number;
      isRepack: boolean;
    };
  };
  customFormats?: Array<{ id: number; name: string }>;
  customFormatScore?: number;
  releaseGroup?: string | null;
  seeders?: number | null;
  leechers?: number | null;
  protocol?: 'torrent' | 'usenet' | 'unknown' | string;
  age?: number;
  ageHours?: number;
  ageMinutes?: number;
  approved?: boolean;
  temporarilyRejected?: boolean;
  rejected?: boolean;
  rejections?: string[];
  publishDate?: string;
  artistName?: string | null;
  albumTitle?: string | null;
  downloadUrl?: string | null;
  infoUrl?: string | null;
  magnetUrl?: string | null;
  infoHash?: string | null;
  artistId?: number | null;
  albumId?: number | null;
}

interface LidarrProfilePrimaryAlbumTypeValue {
  id: number;
  name: string;
}

interface LidarrProfileSecondaryAlbumTypeValue {
  id: number;
  name: string;
}

interface LidarrReleaseStatusValue {
  id: number;
  name: string;
}

export interface LidarrProfilePrimaryAlbumTypeItem {
  albumType: LidarrProfilePrimaryAlbumTypeValue;
  allowed: boolean;
}

export interface LidarrProfileSecondaryAlbumTypeItem {
  albumType: LidarrProfileSecondaryAlbumTypeValue;
  allowed: boolean;
}

export interface LidarrProfileReleaseStatusItem {
  releaseStatus: LidarrReleaseStatusValue;
  allowed: boolean;
}

export interface LidarrMetadataProfile {
  id: number;
  name: string;
  primaryAlbumTypes: LidarrProfilePrimaryAlbumTypeItem[];
  secondaryAlbumTypes: LidarrProfileSecondaryAlbumTypeItem[];
  releaseStatuses: LidarrProfileReleaseStatusItem[];
}

export type LidarrMetadataProfileGetResponse = LidarrMetadataProfile;

export type LidarrMetadataProfileListResponse = ReadonlyArray<LidarrMetadataProfileGetResponse>;

export interface LidarrMetadataProfileCreatePayload {
  name: string;
  primaryAlbumTypes: LidarrProfilePrimaryAlbumTypeItem[];
  secondaryAlbumTypes: LidarrProfileSecondaryAlbumTypeItem[];
  releaseStatuses: LidarrProfileReleaseStatusItem[];
}

export interface LidarrMetadataProfileUpdatePayload extends LidarrMetadataProfileCreatePayload {
  id: number;
}

type LidarrMetadataProfileSchemaResponse = Omit<LidarrMetadataProfile, 'id'>;

export interface LidarrMetadataProfileSchema extends LidarrMetadataProfileSchemaResponse {
  id?: number;
}

/**
 * Minimal quality profile lookup entry for type-safe profile joins
 */
export interface LidarrProfileLookupItem {
  id: number;
  name: string;
}

/**
 * Lookup map keyed by quality profile ID
 */
export type LidarrProfileLookup = ReadonlyMap<number, LidarrProfileLookupItem>;

/**
 * Shared profile join result for Lidarr library items
 */
export interface LidarrProfileJoinResult {
  qualityProfileId: number;
  qualityProfileName: string;
  isPraxrrProfile: boolean;
}

/**
 * Import list from /api/v1/importlist (only the fields Praxrr reads)
 */
export interface LidarrImportList {
  id: number;
  name?: string | null;
  qualityProfileId: number;
  metadataProfileId: number;
}

/**
 * Root folder from /api/v1/rootfolder (only the fields Praxrr reads).
 * Unlike Radarr and Sonarr, a Lidarr root folder carries default quality and metadata profiles.
 */
export interface LidarrRootFolder {
  id: number;
  path?: string | null;
  defaultQualityProfileId: number;
  defaultMetadataProfileId: number;
}
