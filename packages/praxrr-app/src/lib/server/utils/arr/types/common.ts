/**
 * Arr Client Types: shared across Arr apps
 */

export type ArrType = 'radarr' | 'sonarr' | 'lidarr' | 'chaptarr';

/**
 * Custom format reference (minimal, as returned in movie file)
 */
export interface CustomFormatRef {
  id: number;
  name: string;
}

/**
 * Format item within a quality profile
 */
export interface QualityProfileFormatItem {
  format: number;
  name: string;
  score: number;
}

/**
 * Command response from /api/v3/command
 * Shared between Radarr and Sonarr
 */
export interface ArrCommand {
  id: number;
  name: string;
  commandName: string;
  status: 'queued' | 'started' | 'completed' | 'failed' | 'aborted' | 'cancelled' | 'orphaned' | string;
  queued?: string;
  started?: string;
  ended?: string;
  message?: string;
  body?: {
    movieIds?: number[];
    seriesIds?: number[];
    sendUpdatesToClient?: boolean;
  };
}

/**
 * Rename preview item from /api/v3/rename
 * Shows what would be renamed before executing
 */
export interface RenamePreviewItem {
  // Radarr fields
  movieId?: number;
  movieFileId?: number;
  // Sonarr fields
  seriesId?: number;
  seasonNumber?: number;
  episodeNumbers?: number[];
  episodeFileId?: number;
  // Shared fields
  existingPath: string;
  newPath: string;
}

/**
 * Score breakdown showing how each custom format contributes to the total score
 */
export interface ScoreBreakdownItem {
  name: string;
  score: number;
}
