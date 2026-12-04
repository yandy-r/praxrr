/**
 * Pure helpers for the timeline page's source filter.
 */
import type { TimelineListResponse, TimelineSource } from '$server/timeline/types.ts';

export const TIMELINE_SOURCE_KEYS: TimelineSource[] = ['sync', 'canary', 'snapshot', 'rollback'];

/**
 * Value for the `source` query param: `null` when every source is selected (no filter), a
 * comma-separated list for a subset, or `''` when none is selected. The API treats a missing
 * param as "all sources", so callers must not send a request for the `''` case (YAN-505).
 */
export function sourceParam(filters: Record<TimelineSource, boolean>): string | null {
  const chosen = TIMELINE_SOURCE_KEYS.filter((key) => filters[key]);
  if (chosen.length === TIMELINE_SOURCE_KEYS.length) return null;
  return chosen.join(',');
}

/** Empty first page, used when the filter excludes every source. */
export function emptyTimelineResponse(pageSize: number): TimelineListResponse {
  return {
    items: [],
    page: 1,
    pageSize,
    totalRecords: 0,
    totalPages: 0,
    hasNext: false,
    sourceCounts: { sync: 0, canary: 0, snapshot: 0, rollback: 0 },
  };
}
