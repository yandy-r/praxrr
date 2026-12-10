/**
 * Arr Client Types: computed library view items
 */

import type { CustomFormatRef, ScoreBreakdownItem } from './common.ts';
import type { LidarrProfileJoinResult } from './lidarr.ts';

/**
 * Library item with all computed fields for the UI
 */
export interface RadarrLibraryItem {
  // From /movie
  id: number;
  tmdbId?: number;
  title: string;
  year?: number;
  qualityProfileId: number;
  qualityProfileName: string;
  hasFile: boolean;
  dateAdded?: string;
  popularity?: number;

  // From /moviefile (only if hasFile)
  customFormats: CustomFormatRef[];
  customFormatScore: number;
  qualityName?: string;
  fileName?: string;

  // Computed
  scoreBreakdown: ScoreBreakdownItem[];
  cutoffScore: number;
  minScore: number;
  progress: number; // customFormatScore / cutoffFormatScore (0-1, can exceed 1)
  cutoffMet: boolean;
  isPraxrrProfile: boolean; // true if profile name matches a Praxrr database profile
}

/**
 * Computed episode item for Sonarr library view
 */
export interface SonarrEpisodeItem {
  id: number;
  episodeNumber: number;
  seasonNumber: number;
  title: string;
  hasFile: boolean;
  monitored: boolean;
  qualityName?: string;
  fileName?: string;
  size?: number;
  customFormats: CustomFormatRef[];
  customFormatScore: number;
  scoreBreakdown: ScoreBreakdownItem[];
  cutoffScore: number;
  progress: number;
  cutoffMet: boolean;
}

/**
 * Season summary for Sonarr library view
 */
export interface SonarrSeasonItem {
  seasonNumber: number;
  monitored: boolean;
  episodeCount: number;
  episodeFileCount: number;
  totalEpisodeCount: number;
  sizeOnDisk: number;
  percentOfEpisodes: number;
}

/**
 * Sonarr library item (series-level) with all computed fields for the UI
 */
export interface SonarrLibraryItem {
  id: number;
  tvdbId?: number;
  title: string;
  year?: number;
  qualityProfileId: number;
  qualityProfileName: string;
  status?: string;
  monitored: boolean;
  seasonCount: number;
  episodeCount: number;
  episodeFileCount: number;
  totalEpisodeCount: number;
  sizeOnDisk: number;
  percentOfEpisodes: number;
  dateAdded?: string;
  seasons: SonarrSeasonItem[];
  isPraxrrProfile: boolean;
}

/**
 * Lidarr library item (album-level) with profile attribution and artist context
 */
export interface LidarrLibraryItem extends LidarrProfileJoinResult {
  id: number; // albumId
  artistId: number;
  foreignArtistId?: string | null;
  artistName: string;
  title: string;
  year?: number;
  albumType?: string;
  releaseDate?: string;
  status?: string;
  monitored: boolean;
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
  percentOfTracks: number;
  dateAdded?: string;
}
