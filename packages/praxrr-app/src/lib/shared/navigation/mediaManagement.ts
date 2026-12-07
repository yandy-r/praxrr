import { ARR_APP_TYPES } from '#shared/pcd/types.ts';

const MEDIA_MANAGEMENT_SEGMENT = 'media-management';

/** Child segments under `/media-management/{databaseId}/{section}/` that open a nested (new/edit) page. */
const NESTED_PAGE_SEGMENTS: ReadonlySet<string> = new Set<string>(['new', ...ARR_APP_TYPES]);

/**
 * Whether a media-management pathname is a nested create/edit page that should show a Back button.
 *
 * Nested pages live at `/media-management/{databaseId}/{section}/new` or
 * `/media-management/{databaseId}/{section}/{arrType}/{name}` for every concrete Arr app type
 * (Radarr, Sonarr, Lidarr). Any app base path before `media-management` is ignored.
 */
export function isMediaManagementNestedPage(pathname: string): boolean {
  const segments = pathname.split('/').filter((segment) => segment.length > 0);
  const rootIndex = segments.indexOf(MEDIA_MANAGEMENT_SEGMENT);
  if (rootIndex === -1) return false;
  const child = segments[rootIndex + 3];
  return child !== undefined && NESTED_PAGE_SEGMENTS.has(child);
}
