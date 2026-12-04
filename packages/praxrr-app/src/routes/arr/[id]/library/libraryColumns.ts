/**
 * Library table column definitions, default sorts, skeleton rows, persisted column visibility and
 * cell formatters for the Radarr, Sonarr and Lidarr library views.
 */

import { browser } from '$app/env';
import type { Column, SortState } from '$ui/table/types';
import type { RadarrLibraryItem, SonarrLibraryItem, LidarrLibraryItem } from '$utils/arr/types.ts';

export const RADARR_STORAGE_KEY = 'praxrr-library-columns';

export const RADARR_TOGGLEABLE_COLUMNS = [
  'qualityName',
  'customFormatScore',
  'progress',
  'popularity',
  'dateAdded',
] as const;

export type RadarrToggleableColumn = (typeof RADARR_TOGGLEABLE_COLUMNS)[number];

export function loadRadarrColumnVisibility(): Set<RadarrToggleableColumn> {
  if (!browser) return new Set(RADARR_TOGGLEABLE_COLUMNS);
  try {
    const stored = localStorage.getItem(RADARR_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as RadarrToggleableColumn[];
      return new Set(parsed);
    }
  } catch {
    // Ignore invalid localStorage data
  }
  return new Set(RADARR_TOGGLEABLE_COLUMNS);
}

export function saveRadarrColumnVisibility(visible: Set<RadarrToggleableColumn>) {
  if (!browser) return;
  localStorage.setItem(RADARR_STORAGE_KEY, JSON.stringify([...visible]));
}

export const radarrColumnLabels: Record<RadarrToggleableColumn, string> = {
  qualityName: 'Quality',
  customFormatScore: 'Score',
  progress: 'Progress',
  popularity: 'Popularity',
  dateAdded: 'Added',
};

export const SONARR_STORAGE_KEY = 'praxrr-library-sonarr-columns';

export const SONARR_TOGGLEABLE_COLUMNS = ['episodes', 'sizeOnDisk', 'dateAdded'] as const;

export type SonarrToggleableColumn = (typeof SONARR_TOGGLEABLE_COLUMNS)[number];

export function loadSonarrColumnVisibility(): Set<SonarrToggleableColumn> {
  if (!browser) return new Set(SONARR_TOGGLEABLE_COLUMNS);
  try {
    const stored = localStorage.getItem(SONARR_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as SonarrToggleableColumn[];
      return new Set(parsed);
    }
  } catch {
    // Ignore invalid localStorage data
  }
  return new Set(SONARR_TOGGLEABLE_COLUMNS);
}

export function saveSonarrColumnVisibility(visible: Set<SonarrToggleableColumn>) {
  if (!browser) return;
  localStorage.setItem(SONARR_STORAGE_KEY, JSON.stringify([...visible]));
}

export const sonarrColumnLabels: Record<SonarrToggleableColumn, string> = {
  episodes: 'Episodes',
  sizeOnDisk: 'Size',
  dateAdded: 'Added',
};

export const LIDARR_STORAGE_KEY = 'praxrr-library-lidarr-columns';

export const LIDARR_TOGGLEABLE_COLUMNS = ['tracks', 'progress', 'sizeOnDisk', 'dateAdded'] as const;

export type LidarrToggleableColumn = (typeof LIDARR_TOGGLEABLE_COLUMNS)[number];

export function loadLidarrColumnVisibility(): Set<LidarrToggleableColumn> {
  if (!browser) return new Set(LIDARR_TOGGLEABLE_COLUMNS);
  try {
    const stored = localStorage.getItem(LIDARR_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as LidarrToggleableColumn[];
      return new Set(parsed);
    }
  } catch {
    // Ignore invalid localStorage data
  }
  return new Set(LIDARR_TOGGLEABLE_COLUMNS);
}

export function saveLidarrColumnVisibility(visible: Set<LidarrToggleableColumn>) {
  if (!browser) return;
  localStorage.setItem(LIDARR_STORAGE_KEY, JSON.stringify([...visible]));
}

export const lidarrColumnLabels: Record<LidarrToggleableColumn, string> = {
  tracks: 'Tracks',
  progress: 'Progress',
  sizeOnDisk: 'Size',
  dateAdded: 'Added',
};

export const allRadarrColumns: Column<RadarrLibraryItem>[] = [
  { key: 'title', header: 'Title', align: 'left', sortable: true },
  { key: 'qualityProfileName', header: 'Profile', align: 'left', width: 'w-40', sortable: true },
  { key: 'qualityName', header: 'Quality', align: 'left', width: 'w-32', sortable: true },
  {
    key: 'customFormatScore',
    header: 'Score',
    align: 'right',
    width: 'w-28',
    sortable: true,
    defaultSortDirection: 'desc',
  },
  {
    key: 'progress',
    header: 'Progress',
    align: 'center',
    width: 'w-40',
    sortable: true,
    sortAccessor: (row) => row.progress,
    defaultSortDirection: 'desc',
  },
  {
    key: 'popularity',
    header: 'Popularity',
    align: 'right',
    width: 'w-24',
    sortable: true,
    defaultSortDirection: 'desc',
  },
  {
    key: 'dateAdded',
    header: 'Added',
    align: 'right',
    width: 'w-28',
    sortable: true,
    sortAccessor: (row) => (row.dateAdded ? new Date(row.dateAdded).getTime() : 0),
    defaultSortDirection: 'desc',
  },
];

export const radarrDefaultSort: SortState = { key: 'title', direction: 'asc' };

export const radarrSkeletonData: RadarrLibraryItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: `skeleton-${i}`,
  title: '',
  year: 0,
  tmdbId: 0,
  hasFile: true,
  qualityProfileId: 0,
  qualityProfileName: '',
  isPraxrrProfile: false,
  qualityName: null,
  customFormatScore: 0,
  cutoffScore: 0,
  cutoffMet: false,
  progress: 0,
  popularity: 0,
  dateAdded: '',
  fileName: null,
  scoreBreakdown: [],
})) as unknown as RadarrLibraryItem[];

export const allSonarrColumns: Column<SonarrLibraryItem>[] = [
  { key: 'title', header: 'Title', align: 'left', sortable: true },
  { key: 'qualityProfileName', header: 'Profile', align: 'left', width: 'w-40', sortable: true },
  {
    key: 'episodes',
    header: 'Episodes',
    align: 'center',
    width: 'w-28',
    sortable: true,
    sortAccessor: (row) => row.percentOfEpisodes,
    defaultSortDirection: 'desc',
  },
  {
    key: 'sizeOnDisk',
    header: 'Size',
    align: 'right',
    width: 'w-24',
    sortable: true,
    sortAccessor: (row) => row.sizeOnDisk,
    defaultSortDirection: 'desc',
  },
  {
    key: 'dateAdded',
    header: 'Added',
    align: 'right',
    width: 'w-28',
    sortable: true,
    sortAccessor: (row) => (row.dateAdded ? new Date(row.dateAdded).getTime() : 0),
    defaultSortDirection: 'desc',
  },
];

export const sonarrDefaultSort: SortState = { key: 'title', direction: 'asc' };

export const sonarrSkeletonData: SonarrLibraryItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: i,
  title: '',
  year: 0,
  qualityProfileId: 0,
  qualityProfileName: '',
  monitored: true,
  seasonCount: 0,
  episodeCount: 0,
  episodeFileCount: 0,
  totalEpisodeCount: 0,
  sizeOnDisk: 0,
  percentOfEpisodes: 0,
  dateAdded: '',
  seasons: [],
  isPraxrrProfile: false,
})) as unknown as SonarrLibraryItem[];

export const allLidarrColumns: Column<LidarrLibraryItem>[] = [
  { key: 'title', header: 'Album', align: 'left', sortable: true },
  { key: 'qualityProfileName', header: 'Profile', align: 'left', width: 'w-40', sortable: true },
  {
    key: 'tracks',
    header: 'Tracks',
    align: 'center',
    width: 'w-28',
    sortable: true,
    sortAccessor: (row) => row.trackCount,
  },
  {
    key: 'progress',
    header: 'Progress',
    align: 'center',
    width: 'w-40',
    sortable: true,
    sortAccessor: (row) => getLidarrProgressPercent(row),
    defaultSortDirection: 'desc',
  },
  {
    key: 'sizeOnDisk',
    header: 'Size',
    align: 'right',
    width: 'w-24',
    sortable: true,
    sortAccessor: (row) => row.sizeOnDisk,
    defaultSortDirection: 'desc',
  },
  {
    key: 'dateAdded',
    header: 'Added',
    align: 'right',
    width: 'w-28',
    sortable: true,
    sortAccessor: (row) => (row.dateAdded ? new Date(row.dateAdded).getTime() : 0),
    defaultSortDirection: 'desc',
  },
];

export const lidarrDefaultSort: SortState = { key: 'title', direction: 'asc' };

export const lidarrSkeletonData: LidarrLibraryItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: i,
  artistId: 0,
  artistName: '',
  title: '',
  qualityProfileId: 0,
  qualityProfileName: '',
  isPraxrrProfile: false,
  monitored: true,
  trackFileCount: 0,
  trackCount: 0,
  totalTrackCount: 0,
  sizeOnDisk: 0,
  percentOfTracks: 0,
  dateAdded: '',
}));

export function formatDate(isoString?: string): string {
  if (!isoString) return '-';
  const date = new Date(isoString);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
}

export function formatSize(bytes: number): string {
  if (!bytes) return '-';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

export function getLidarrProgressPercent(row: LidarrLibraryItem): number {
  if (row.trackCount > 0) {
    return (row.trackFileCount / row.trackCount) * 100;
  }
  return row.percentOfTracks;
}
