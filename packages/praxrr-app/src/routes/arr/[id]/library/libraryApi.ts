/**
 * Library API response types, pagination/metadata parsing, filter types and error-message helpers
 * for the Arr library page.
 */

import type { RadarrLibraryItem, SonarrLibraryItem, LidarrLibraryItem } from '$utils/arr/types.ts';
import { getArrAppMetadata, isArrAppType } from '$shared/arr/capabilities.ts';

export const DEFAULT_LIBRARY_PAGE = 1;

export const DEFAULT_LIBRARY_PAGE_SIZE = 100;

export interface LibraryMetaProfile {
  databaseId: number;
  databaseName: string;
  profiles: string[];
}

export type LibraryApiResponse =
  | {
      type: 'radarr';
      items: RadarrLibraryItem[];
      profilesByDatabase: LibraryMetaProfile[];
      page?: number;
      pageSize?: number;
      totalRecords?: number;
      totalPages?: number;
      hasNext?: boolean;
    }
  | {
      type: 'sonarr';
      items: SonarrLibraryItem[];
      profilesByDatabase: LibraryMetaProfile[];
      page?: number;
      pageSize?: number;
      totalRecords?: number;
      totalPages?: number;
      hasNext?: boolean;
    }
  | {
      type: 'lidarr';
      items: LidarrLibraryItem[];
      profilesByDatabase: LibraryMetaProfile[];
      page?: number;
      pageSize?: number;
      totalRecords?: number;
      totalPages?: number;
      hasNext?: boolean;
    };

export const parsePositiveInt = (value: string | null, fallback: number, min = 1): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isInteger(parsed) || parsed < min) {
    return fallback;
  }

  return parsed;
};

export const parseMetadataInt = (value: unknown, fallback: number): number => {
  return typeof value === 'number' && Number.isInteger(value) ? value : fallback;
};

export const parseMetadataBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }

  return fallback;
};

export const readLibraryResponseMetadata = (rawValue: unknown, fallback: number): number => {
  const parsed = parseMetadataInt(rawValue, fallback);
  return parsed < 0 ? fallback : parsed;
};

export const getFilterSignature = (
  filters: {
    field: string;
    operator: string;
    value: unknown;
  }[]
): string => filters.map((filter) => `${filter.field}:${filter.operator}:${String(filter.value)}`).join('|');

export const normalizeLibraryQuery = (value?: string | null) => {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
};

export function getLibraryUnsupportedMessage(instanceType: string): string {
  if (isArrAppType(instanceType)) {
    return `${getArrAppMetadata(instanceType).label} library view is not available in this version yet.`;
  }

  return 'This instance type does not support library view in this version.';
}

export async function getLibraryErrorMessage(response: Response): Promise<string> {
  try {
    const payload = await response.json();
    if (payload && typeof payload.error === 'string' && payload.error.trim().length > 0) {
      return payload.error;
    }
  } catch {
    // Fall back to status-based messaging when the error body is not JSON.
  }

  if (response.statusText) {
    return `Failed to fetch library: ${response.statusText}`;
  }

  return `Failed to fetch library (${response.status})`;
}

export function isUnsupportedLibraryError(status: number, message: string): boolean {
  if (status < 400 || status >= 500) {
    return false;
  }

  const normalizedMessage = message.toLowerCase();
  return (
    normalizedMessage.includes('unsupported instance type') ||
    (normalizedMessage.includes('library') && normalizedMessage.includes('not supported'))
  );
}

export type FilterOperator = 'eq' | 'neq';

export type FilterField = 'qualityName' | 'qualityProfileName';

export interface ActiveFilter {
  field: FilterField;
  operator: FilterOperator;
  value: string | number | boolean;
  label: string;
}

export function buildLibraryUrl(
  instanceId: number,
  params: {
    page: number;
    pageSize: number;
    query?: string;
    sortKey?: string;
    sortDirection?: string;
  }
): string {
  const searchParams = new URLSearchParams({
    instanceId: String(instanceId),
    page: String(params.page),
    pageSize: String(params.pageSize),
  });

  const query = params.query?.trim();
  if (query) {
    searchParams.set('query', query);
  }

  if (params.sortKey) {
    searchParams.set('sortKey', params.sortKey);
  }

  if (params.sortDirection) {
    searchParams.set('sortDirection', params.sortDirection);
  }

  return `/api/v1/arr/library?${searchParams.toString()}`;
}
