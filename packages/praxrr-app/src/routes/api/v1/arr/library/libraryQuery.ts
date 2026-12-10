import type {
  RadarrLibraryItem as RuntimeRadarrLibraryItem,
  SonarrLibraryItem as RuntimeSonarrLibraryItem,
  LidarrLibraryItem as RuntimeLidarrLibraryItem,
} from '#utils/arr/types.ts';

type SortDirection = 'asc' | 'desc';

type LibraryItem = RuntimeRadarrLibraryItem | RuntimeSonarrLibraryItem | RuntimeLidarrLibraryItem;

export type LibraryQuery = {
  page: number;
  pageSize: number;
  query?: string;
  sortKey?: string;
  sortDirection: SortDirection;
};

const LIBRARY_DEFAULT_PAGE = 1;
const LIBRARY_DEFAULT_PAGE_SIZE = 100;
const LIBRARY_MAX_PAGE_SIZE = 250;
const LIBRARY_DEFAULT_SORT_DIRECTION = 'asc';
export const LIBRARY_SORT_KEYS_BY_TYPE = {
  radarr: new Set([
    'id',
    'title',
    'year',
    'qualityProfileName',
    'qualityName',
    'qualityScore',
    'customFormatScore',
    'progress',
    'popularity',
    'dateAdded',
  ]),
  sonarr: new Set([
    'id',
    'title',
    'year',
    'qualityProfileName',
    'status',
    'percentOfEpisodes',
    'episodeCount',
    'seasonCount',
    'dateAdded',
  ]),
  lidarr: new Set([
    'id',
    'title',
    'artistName',
    'year',
    'qualityProfileName',
    'status',
    'percentOfTracks',
    'trackCount',
    'dateAdded',
  ]),
} as const;

export function parseLibraryQuery(url: URL): LibraryQuery {
  const page = parsePageSizeOrPage(url.searchParams.get('page'), LIBRARY_DEFAULT_PAGE, 1, 'page');
  const pageSize = parsePageSizeOrPage(
    url.searchParams.get('pageSize'),
    LIBRARY_DEFAULT_PAGE_SIZE,
    1,
    'pageSize',
    LIBRARY_MAX_PAGE_SIZE
  );

  const sortDirectionRaw = url.searchParams.get('sortDirection');
  const sortDirection = parseSortDirection(sortDirectionRaw);

  const sortKey = url.searchParams.get('sortKey')?.trim() || undefined;
  const query = url.searchParams.get('query')?.trim() || undefined;

  return {
    page,
    pageSize,
    query: query?.length ? query : undefined,
    sortKey: sortKey?.length ? sortKey : undefined,
    sortDirection,
  };
}

function parsePageSizeOrPage(raw: string | null, fallback: number, min: number, name: string, max?: number): number {
  if (!raw) {
    return fallback;
  }

  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    throw new Error(`Invalid ${name}`);
  }

  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`Invalid ${name}`);
  }

  if (max !== undefined && value > max) {
    return max;
  }

  return value;
}

function parseSortDirection(raw: string | null): SortDirection {
  if (!raw) {
    return LIBRARY_DEFAULT_SORT_DIRECTION;
  }

  const normalized = raw.trim().toLowerCase();
  if (normalized !== 'asc' && normalized !== 'desc') {
    throw new Error('Invalid sortDirection');
  }

  return normalized;
}

export function validateSortKey(type: 'radarr' | 'sonarr' | 'lidarr', sortKey: string | undefined): void {
  if (!sortKey) {
    return;
  }

  if (!LIBRARY_SORT_KEYS_BY_TYPE[type].has(sortKey)) {
    throw new Error('Invalid sortKey');
  }
}

function getSearchableText(item: LibraryItem): string {
  return [
    item.title,
    'artistName' in item && typeof item.artistName === 'string' ? item.artistName : undefined,
    item.qualityProfileName,
    'qualityName' in item && typeof item.qualityName === 'string' ? item.qualityName : undefined,
    'status' in item && typeof item.status === 'string' ? item.status : undefined,
    item.year,
    item.id,
  ]
    .filter((value): value is string | number => typeof value === 'string' || typeof value === 'number')
    .map((value) => String(value).toLowerCase())
    .join(' ');
}

function resolveSortValue(item: LibraryItem, sortKey: string): unknown {
  if (sortKey in item) {
    return (item as unknown as Record<string, unknown>)[sortKey];
  }

  return undefined;
}

function compareSortValues(a: unknown, b: unknown): number {
  if (a === b) {
    return 0;
  }

  if (a === undefined || a === null) {
    return 1;
  }

  if (b === undefined || b === null) {
    return -1;
  }

  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b);
  }

  return String(a).localeCompare(String(b));
}

export function applyLibraryQueryAndPagination<T extends LibraryItem>(
  items: T[],
  query: LibraryQuery,
  sortKeys: ReadonlySet<string>
): {
  items: T[];
  page: number;
  pageSize: number;
  totalRecords: number;
  totalPages: number;
  hasNext: boolean;
} {
  const queryText = query.query?.trim().toLowerCase();

  const filteredItems = queryText ? items.filter((item) => getSearchableText(item).includes(queryText)) : [...items];

  const sortedItems =
    query.sortKey && sortKeys.has(query.sortKey)
      ? [...filteredItems]
          .map((item, index) => ({ item, index }))
          .sort((a, b) => {
            const compare = compareSortValues(
              resolveSortValue(a.item, query.sortKey as string),
              resolveSortValue(b.item, query.sortKey as string)
            );

            if (compare !== 0) {
              return query.sortDirection === 'asc' ? compare : -compare;
            }

            return a.index - b.index;
          })
          .map((entry) => entry.item)
      : [...filteredItems];

  const totalRecords = sortedItems.length;
  const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / query.pageSize);
  const start = (query.page - 1) * query.pageSize;
  const end = start + query.pageSize;

  return {
    items: sortedItems.slice(start, end),
    page: query.page,
    pageSize: query.pageSize,
    totalRecords,
    totalPages,
    hasNext: query.page < totalPages,
  };
}
