import type { Column, SortState } from '#ui/table/types.ts';
import type { SourceKind, SourceRef } from '#shared/sources/types.ts';

/** Common fields shared by all TRaSH source browse list rows. */
export interface TrashEntityRow {
  name: string;
  sourceType?: SourceKind;
  sourceDatabaseId?: number;
  sourceDatabaseName?: string;
  trashId?: string;
}

/** Source context passed from TRaSH browse page loaders. */
export interface TrashSourceContext {
  availableSources: SourceRef[];
  showAllSourcesTab: boolean;
  defaultSourceKey: string;
  filterDisabledReason: string | null;
}

/** Minimal TRaSH source metadata required by the browse list view. */
export interface TrashSourceSummary {
  id: number;
  name?: string | null;
}

/** Static per-entity metadata for a TRaSH source browse list page. */
export interface TrashEntitySection {
  /** Route segment under /databases/trash/[id]/ */
  slug: 'custom-formats' | 'naming' | 'quality-profiles' | 'quality-sizes';
  /** Page document title prefix */
  title: string;
  /** Plural lowercase noun used in search placeholder, filter aria-label, and empty-state messages */
  noun: string;
  /** localStorage key prefix (source id is appended as `:${sourceId}`). Keep byte-identical. */
  storagePrefix: string;
}

export const TRASH_CUSTOM_FORMATS_SECTION: TrashEntitySection = {
  slug: 'custom-formats',
  title: 'Custom Formats',
  noun: 'custom formats',
  storagePrefix: 'trashCustomFormatsSourceFilter',
};

export const TRASH_NAMING_SECTION: TrashEntitySection = {
  slug: 'naming',
  title: 'Naming',
  noun: 'naming configs',
  storagePrefix: 'trashNamingSourceFilter',
};

export const TRASH_QUALITY_PROFILES_SECTION: TrashEntitySection = {
  slug: 'quality-profiles',
  title: 'Quality Profiles',
  noun: 'quality profiles',
  storagePrefix: 'trashQualityProfilesSourceFilter',
};

export const TRASH_QUALITY_SIZES_SECTION: TrashEntitySection = {
  slug: 'quality-sizes',
  title: 'Quality Sizes',
  noun: 'quality sizes',
  storagePrefix: 'trashQualitySizesSourceFilter',
};

export function getTrashSourceFilterStorageKey(storagePrefix: string, sourceId: number): string {
  return `${storagePrefix}:${sourceId}`;
}

export function buildTrashEntityColumns<T extends TrashEntityRow>(
  extraColumns: readonly Column<T>[],
  showAllSourcesTab: boolean
): Column<T>[] {
  const columns: Column<T>[] = [];
  if (showAllSourcesTab) {
    columns.push({
      key: 'sourceDatabaseName',
      header: 'Source',
      sortable: true,
    });
  }
  columns.push({
    key: 'name',
    header: 'Name',
    sortable: true,
  });
  columns.push(...extraColumns);
  return columns;
}

export function getAllowedSortKeys<T extends TrashEntityRow>(extraColumns: readonly Column<T>[]): string[] {
  return Array.from(
    new Set([
      'name',
      'sourceDatabaseName',
      ...extraColumns.filter((column) => column.sortable).map((column) => column.key),
    ])
  );
}

export function parseTrashListUrlState(
  searchParams: Pick<URLSearchParams, 'get'>,
  allowedSortKeys: readonly string[]
): { query: string; sort: SortState | null } {
  const query = searchParams.get('q')?.trim() ?? '';
  const key = searchParams.get('sort')?.trim() ?? '';
  const sort: SortState | null =
    key.length > 0 && allowedSortKeys.includes(key)
      ? {
          key,
          direction: searchParams.get('dir') === 'desc' ? 'desc' : 'asc',
        }
      : null;

  return { query, sort };
}

export function buildTrashListNextUrl(currentHref: string, query: string, sort: SortState | null): string | null {
  const url = new URL(currentHref);
  const current = `${url.pathname}${url.search}${url.hash}`;
  const nextQuery = query.trim();

  if (nextQuery) {
    url.searchParams.set('q', nextQuery);
  } else {
    url.searchParams.delete('q');
  }

  if (sort) {
    url.searchParams.set('sort', sort.key);
    url.searchParams.set('dir', sort.direction);
  } else {
    url.searchParams.delete('sort');
    url.searchParams.delete('dir');
  }

  const next = `${url.pathname}${url.search}${url.hash}`;
  return next !== current ? next : null;
}

export function filterTrashEntitiesByQuery<T extends TrashEntityRow>(items: readonly T[], query: string): T[] {
  if (!query) {
    return [...items];
  }

  const queryLower = query.toLowerCase();
  return items.filter((item) => item.name.toLowerCase().includes(queryLower));
}

export function getTrashListEmptyMessage(noun: string, sourceFilterActive: boolean, hasSearchQuery: boolean): string {
  if (sourceFilterActive) {
    return hasSearchQuery
      ? `No ${noun} match your search and selected sources`
      : `No ${noun} match your selected sources`;
  }

  return `No ${noun} match your search`;
}

export function getTrashEntityRowHref(
  slug: TrashEntitySection['slug'],
  row: Pick<TrashEntityRow, 'sourceDatabaseId' | 'trashId'>,
  fallbackSourceId: number
): string | null {
  if (!row.trashId) {
    return null;
  }

  const sourceId = row.sourceDatabaseId ?? fallbackSourceId;
  return `/databases/trash/${sourceId}/${slug}/${row.trashId}/`;
}
