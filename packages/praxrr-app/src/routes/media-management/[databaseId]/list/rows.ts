import type { ComponentType } from 'svelte';
import { type ArrAppType, getArrAppMetadata, isArrAppType } from '#shared/arr/capabilities.ts';
import { getMediaManagementRouteName } from '#shared/arr/displayName.ts';
import type { LocallyModifiable } from '#shared/pcd/display/common.ts';
import type { SourceKind, SourceRef } from '#shared/sources/types.ts';
import type { ListSection } from './sections.ts';

/** Fields every media management list row has. Rows without source fields belong to the current database. */
export interface ListRow extends LocallyModifiable {
  name: string;
  arr_type: string;
  sourceType?: SourceKind;
  sourceDatabaseId?: number;
  sourceDatabaseName?: string;
  trashId?: string;
}

export interface ListDatabase {
  id: number;
  name: string;
}

export interface ListSourceContext {
  availableSources: SourceRef[];
  showAllSourcesTab: boolean;
  defaultSourceKey: string;
  filterDisabledReason: string | null;
}

/** Status chip, shown as a Badge in the table and a Label on a card. */
export interface ListTag {
  text: string;
  tone: 'neutral' | 'success' | 'warning';
}

/** Section-specific table column whose cells are status chips. */
export interface TagColumn<T> {
  key: string;
  header: string;
  headerIcon?: ComponentType;
  tags: (row: T) => ListTag[];
}

interface ResolvedSource {
  type: SourceKind;
  name: string;
  arrType: ArrAppType | null;
}

/** Unique across sources: two databases can hold a config with the same Arr type and name. */
export function getRowKey(row: ListRow): string {
  return JSON.stringify([row.sourceType, row.sourceDatabaseId, row.trashId, row.arr_type, row.name]);
}

export function getArrTypeLabel(arrType: string): string {
  if (isArrAppType(arrType)) {
    return getArrAppMetadata(arrType).label;
  }
  return arrType ? arrType.charAt(0).toUpperCase() + arrType.slice(1) : 'Unknown';
}

export function resolveRowSource(
  row: ListRow,
  sources: readonly SourceRef[],
  currentDatabase: ListDatabase
): ResolvedSource {
  if (!row.sourceType || typeof row.sourceDatabaseId !== 'number') {
    return { type: 'pcd', name: currentDatabase.name, arrType: null };
  }

  const matched = sources.find((source) => source.type === row.sourceType && source.id === row.sourceDatabaseId);
  if (matched) {
    return { type: matched.type, name: matched.name, arrType: matched.type === 'trash' ? matched.arrType : null };
  }

  return {
    type: row.sourceType,
    name: row.sourceDatabaseName ?? `Source ${row.sourceDatabaseId}`,
    arrType: null,
  };
}

function getOwningDatabaseId(row: ListRow, currentDatabaseId: number): number {
  return row.sourceType === 'pcd' && typeof row.sourceDatabaseId === 'number'
    ? row.sourceDatabaseId
    : currentDatabaseId;
}

/** Row actions run against the current database, so rows from other databases and TRaSH sources get none. */
export function isEditableRow(row: ListRow, currentDatabaseId: number): boolean {
  return row.sourceType !== 'trash' && getOwningDatabaseId(row, currentDatabaseId) === currentDatabaseId;
}

export function getRowHref(
  section: Pick<ListSection, 'slug' | 'trashSlug'>,
  row: ListRow,
  currentDatabaseId: number
): string | undefined {
  if (row.sourceType === 'trash') {
    return section.trashSlug && row.trashId
      ? `/databases/trash/${row.sourceDatabaseId}/${section.trashSlug}/${row.trashId}/`
      : undefined;
  }

  const listHref = `/media-management/${getOwningDatabaseId(row, currentDatabaseId)}/${section.slug}`;
  const routeName = getMediaManagementRouteName(row.name, row.arr_type).trim();
  if (!routeName || !isArrAppType(row.arr_type)) {
    return listHref;
  }

  return `${listHref}/${row.arr_type}/${encodeURIComponent(routeName)}`;
}
