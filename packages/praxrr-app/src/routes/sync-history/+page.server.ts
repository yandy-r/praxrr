import type { ServerLoad } from '@sveltejs/kit';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { syncHistoryQueries, type SyncHistoryFilters, type SyncHistorySummary } from '#db/queries/syncHistory.ts';
import { isSyncPreviewArrType, type SyncPreviewArrType } from '#sync/preview/types.ts';
import { parseDateBound } from '#sync/syncHistory/filters.ts';
import { LIVE_DEPENDENCY_KEYS } from '#shared/events/types.ts';
import { parsePositiveInt, parsePositiveInteger } from '#http/params.ts';

/** Eligible instance picker option (id/name/type only — never credentials). */
interface SyncHistoryInstanceOption {
  id: number;
  name: string;
  type: SyncPreviewArrType;
}

/** Typed shape returned by the sync-history list load. */
interface SyncHistoryPageData {
  rows: SyncHistorySummary[];
  total: number;
  page: number;
  pageSize: number;
  filters: SyncHistoryFilters;
  instances: SyncHistoryInstanceOption[];
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 250;

/** Parse a page param like `/api/v1/sync-history` does, but fall back on an invalid value instead of failing. */
function pagePositiveInt(raw: string | null, fallback: number, name: string, max?: number): number {
  try {
    return parsePositiveInt(raw, fallback, name, max);
  } catch {
    return fallback;
  }
}

/**
 * Normalize a `from`/`to` bound the same way `/api/v1/sync-history` does, so a
 * date-only `to` covers the whole selected day. A malformed bound is dropped
 * rather than failing the page (the API answers 400 for the same input).
 */
function pageDateBound(raw: string | null, name: string, bound: 'lower' | 'upper'): string | undefined {
  try {
    return parseDateBound(raw, name, bound);
  } catch {
    return undefined;
  }
}

/**
 * Sync-history list load.
 *
 * Parses list/filter query params, runs the shared filtered `search` + `count`
 * (so pagination totals never diverge from the returned page), and exposes only the
 * eligible instance picker list (id/name/type) — the same eligibility gate used by
 * the sync-preview and drift surfaces (`radarr|sonarr|lidarr`), never credentials.
 */
export const load: ServerLoad = ({ url, depends }) => {
  depends(LIVE_DEPENDENCY_KEYS.syncHistory);

  const params = url.searchParams;

  const page = pagePositiveInt(params.get('page'), 1, 'page');
  const pageSize = pagePositiveInt(params.get('pageSize'), DEFAULT_PAGE_SIZE, 'pageSize', MAX_PAGE_SIZE);

  const instanceIdResult = parsePositiveInteger(params.get('instanceId'), 'instanceId');

  const filters: SyncHistoryFilters = {
    instanceId: 'error' in instanceIdResult ? undefined : instanceIdResult.value,
    arrType: params.get('arrType') || undefined,
    status: params.get('status') || undefined,
    trigger: params.get('trigger') || undefined,
    section: params.get('section') || undefined,
    from: pageDateBound(params.get('from'), 'from', 'lower'),
    to: pageDateBound(params.get('to'), 'to', 'upper'),
    q: params.get('q') || undefined,
  };

  const offset = (page - 1) * pageSize;
  const rows = syncHistoryQueries.search(filters, { limit: pageSize, offset });
  const total = syncHistoryQueries.count(filters);

  const instances: SyncHistoryInstanceOption[] = arrInstancesQueries
    .getEnabled()
    .filter((instance) => isSyncPreviewArrType(instance.type))
    .map((instance) => ({
      id: instance.id,
      name: instance.name,
      type: instance.type as SyncPreviewArrType,
    }));

  const data: SyncHistoryPageData = { rows, total, page, pageSize, filters, instances };
  return data;
};
