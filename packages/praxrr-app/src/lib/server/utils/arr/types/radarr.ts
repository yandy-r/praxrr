/**
 * Arr Client Types: Radarr API payloads
 */

import type { CustomFormatRef, QualityProfileFormatItem } from './common.ts';

/**
 * Movie from /api/v3/movie
 */
export interface RadarrMovie {
  id: number;
  title: string;
  originalTitle?: string;
  sortTitle?: string;
  year?: number;
  qualityProfileId: number;
  hasFile: boolean;
  movieFileId?: number;
  monitored?: boolean;
  minimumAvailability?: string;
  runtime?: number;
  tmdbId?: number;
  imdbId?: string;
  added?: string;
  inCinemas?: string;
  digitalRelease?: string;
  physicalRelease?: string;
  ratings?: {
    imdb?: { votes: number; value: number };
    tmdb?: { votes: number; value: number };
    rottenTomatoes?: { votes: number; value: number };
    trakt?: { votes: number; value: number };
  };
  genres?: string[];
  keywords?: string[];
  overview?: string;
  images?: { coverType: string; url: string; remoteUrl?: string }[];
  path?: string;
  studio?: string;
  rootFolderPath?: string;
  sizeOnDisk?: number;
  status?: string;
  tags?: number[];
  collection?: {
    title?: string;
    name?: string; // Deprecated, use title
    tmdbId?: number;
  };
  popularity?: number;
  originalLanguage?: {
    id: number;
    name: string;
  };
}

/**
 * Movie file from /api/v3/moviefile
 */
export interface RadarrMovieFile {
  id: number;
  movieId: number;
  relativePath?: string;
  path?: string;
  size?: number;
  dateAdded?: string;
  quality?: {
    quality: { id: number; name: string; source?: string; resolution?: number };
    revision?: { version: number; real: number; isRepack?: boolean };
  };
  customFormats: CustomFormatRef[];
  customFormatScore: number;
  mediaInfo?: {
    audioBitrate?: number;
    audioChannels?: number;
    audioCodec?: string;
    audioLanguages?: string;
    audioStreamCount?: number;
    videoBitDepth?: number;
    videoBitrate?: number;
    videoCodec?: string;
    videoFps?: number;
    videoDynamicRange?: string;
    videoDynamicRangeType?: string;
    resolution?: string;
    runTime?: string;
    scanType?: string;
    subtitles?: string;
  };
  originalFilePath?: string;
  sceneName?: string;
  releaseGroup?: string;
  edition?: string;
  languages?: { id: number; name: string }[];
}

/**
 * Quality profile from /api/v3/qualityprofile
 */
export interface RadarrQualityProfile {
  id: number;
  name: string;
  upgradeAllowed?: boolean;
  cutoff?: number;
  cutoffFormatScore: number;
  minFormatScore: number;
  formatItems: QualityProfileFormatItem[];
  items?: {
    id?: number;
    name?: string;
    quality?: { id: number; name: string; source?: string; resolution?: number };
    items?: unknown[];
    allowed?: boolean;
  }[];
}

/**
 * Tag from /api/v3/tag
 */
export interface RadarrTag {
  id: number;
  label: string;
}

/**
 * Queue item from /api/v3/queue
 * Represents a download in progress or completed
 */
export interface RadarrQueueItem {
  id: number;
  movieId: number;
  title: string;
  status: string;
  quality: {
    quality: { id: number; name: string; source?: string; resolution?: number };
    revision?: { version: number; real: number; isRepack?: boolean };
  };
  customFormats: CustomFormatRef[];
  customFormatScore: number;
  downloadId: string;
  protocol: 'torrent' | 'usenet' | 'unknown';
  indexer: string;
}

/**
 * Release from /api/v3/release (Radarr)
 * Returned by interactive search endpoint
 */
export interface RadarrRelease {
  guid: string;
  title: string;
  size: number;
  indexer: string;
  indexerId: number;
  languages: Array<{ id: number; name: string }>;
  indexerFlags: string[]; // String array like ["G_Internal", "G_Freeleech"]
  quality: {
    quality: {
      id: number;
      name: string;
      source: string;
      resolution: number;
      modifier: string;
    };
    revision?: {
      version: number;
      real: number;
      isRepack: boolean;
    };
  };
  customFormats: Array<{ id: number; name: string }>;
  customFormatScore: number;
  releaseGroup: string | null;
  seeders: number | null;
  leechers: number | null;
  protocol: 'torrent' | 'usenet' | 'unknown';
  age: number;
  ageHours: number;
  ageMinutes: number;
  approved: boolean;
  temporarilyRejected: boolean;
  rejected: boolean;
  rejections: string[];
  publishDate: string;
  downloadUrl: string | null;
  infoUrl: string | null;
  magnetUrl: string | null;
  infoHash: string | null;
}

/**
 * Import list from /api/v3/importlist (only the fields Praxrr reads)
 */
export interface RadarrImportList {
  id: number;
  name?: string | null;
  qualityProfileId: number;
}

/**
 * Movie collection from /api/v3/collection (only the fields Praxrr reads)
 */
export interface RadarrCollection {
  id: number;
  title?: string | null;
  qualityProfileId: number;
}
