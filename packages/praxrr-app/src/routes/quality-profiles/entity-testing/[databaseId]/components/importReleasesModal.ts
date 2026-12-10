// Library items
export type LibraryItem = {
  id: number;
  title: string;
  year?: number;
  tmdbId?: number;
  tvdbId?: number;
  seasons?: number[]; // Available seasons for TV series
};

// Releases from search
export type GroupedRelease = {
  title: string;
  size: number;
  indexers: string[];
  languages: string[];
  flags: string[];
  occurrences: number;
};

// Sort state for releases
export type SortField = 'title' | 'size' | 'indexers';
export type SortDirection = 'asc' | 'desc';

export function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}
