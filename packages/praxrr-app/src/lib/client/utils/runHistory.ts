/**
 * Shared filtering and formatting for job run history tables (upgrades, rename).
 */

export type RunStatus = 'success' | 'partial' | 'failed' | 'skipped';
export type RunDateFilter = 'all' | 'today' | 'yesterday' | 'week' | 'month';
export type RunStatusFilter = 'all' | RunStatus;

/** The fields every run history log shares. */
export interface RunLog {
  id: string;
  startedAt: string;
  completedAt: string;
  status: RunStatus;
}

export const RUN_DATE_FILTER_OPTIONS: readonly { value: RunDateFilter; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'Last 30 days' },
];

export const RUN_STATUS_FILTER_OPTIONS: readonly { value: RunStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'success', label: 'Success' },
  { value: 'partial', label: 'Partial' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Skipped' },
];

export interface RunFilterOptions<T extends RunLog> {
  /** Raw search text; matching is case-insensitive. */
  query: string;
  /** Feature-specific text match, given the lowercased query. The run status always matches. */
  matchesQuery: (run: T, queryLower: string) => boolean;
  date: RunDateFilter;
  status: RunStatusFilter;
  /** Optional feature-specific filter, applied after the shared ones. */
  extraFilter?: ((run: T) => boolean) | null;
  /** Reference time for the date filter; defaults to now. */
  now?: Date;
}

/** Whether `startedAt` falls in the date range, measured from local midnight of `now`. */
export function matchesDateFilter(startedAt: string, date: RunDateFilter, now: Date = new Date()): boolean {
  if (date === 'all') return true;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDate = new Date(startedAt);
  const daysBefore = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - days);
    return d;
  };

  switch (date) {
    case 'today':
      return itemDate >= today;
    case 'yesterday':
      return itemDate >= daysBefore(1) && itemDate < today;
    case 'week':
      return itemDate >= daysBefore(7);
    case 'month':
      return itemDate >= daysBefore(30);
  }
}

export function filterRuns<T extends RunLog>(runs: T[], options: RunFilterOptions<T>): T[] {
  const queryLower = options.query.toLowerCase();
  const now = options.now ?? new Date();

  return runs.filter(
    (run) =>
      (!queryLower || options.matchesQuery(run, queryLower) || run.status.toLowerCase().includes(queryLower)) &&
      matchesDateFilter(run.startedAt, options.date, now) &&
      (options.status === 'all' || run.status === options.status) &&
      (!options.extraFilter || options.extraFilter(run))
  );
}

/** Runs are listed newest first, so the oldest run is #1. */
export function getRunNumber(runs: RunLog[], run: RunLog): number {
  return runs.length - runs.findIndex((r) => r.id === run.id);
}

export function formatRunDate(isoString: string, now: Date = new Date()): string {
  const date = new Date(isoString);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  let dateStr: string;
  if (date.toDateString() === now.toDateString()) {
    dateStr = 'Today';
  } else if (date.toDateString() === yesterday.toDateString()) {
    dateStr = 'Yesterday';
  } else {
    dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  const timeStr = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${dateStr}, ${timeStr}`;
}

export function formatRunDuration(startedAt: string, completedAt: string): string {
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}
