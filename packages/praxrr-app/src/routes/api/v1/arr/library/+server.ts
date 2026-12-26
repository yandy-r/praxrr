import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import type {
  ArrType,
  RadarrLibraryItem as RuntimeRadarrLibraryItem,
  SonarrLibraryItem as RuntimeSonarrLibraryItem,
  LidarrLibraryItem as RuntimeLidarrLibraryItem,
} from '#utils/arr/types.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { cache, buildArrLibraryCacheKey, getArrLibraryCachePrefix } from '#cache/cache.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import type { LidarrClient } from '#utils/arr/clients/lidarr.ts';
import type { RadarrClient } from '#utils/arr/clients/radarr.ts';
import type { SonarrClient } from '#utils/arr/clients/sonarr.ts';
import { logger } from '#logger/logger.ts';
import {
  type LibraryQuery,
  LIBRARY_SORT_KEYS_BY_TYPE,
  parseLibraryQuery,
  validateSortKey,
  applyLibraryQueryAndPagination,
} from './libraryQuery.ts';
import { getPraxrrProfileNames, getProfilesByDatabase } from './libraryProfiles.ts';
import { parsePositiveInteger } from '#http/params.ts';

type LibraryResponse = components['schemas']['LibraryResponse'];
type ErrorResponse = components['schemas']['ErrorResponse'];

const LIBRARY_FETCH_FAILED_MESSAGE = 'Failed to fetch library. Check the server logs for details.';

const LIBRARY_CACHE_TTL = 300; // 5 minutes

/**
 * GET /api/v1/arr/library
 *
 * Get the full library from an Arr instance with quality profile,
 * score, and progress information.
 *
 * Query params:
 * - instanceId: Arr instance ID (required)
 * - page: page number (default 1)
 * - pageSize: max 250, default 100
 */
export const GET: RequestHandler = async ({ url }) => {
  const instanceId = url.searchParams.get('instanceId');

  if (!instanceId) {
    return json({ error: 'instanceId is required' } satisfies ErrorResponse, { status: 400 });
  }

  const instanceIdResult = parsePositiveInteger(instanceId, 'instanceId');
  if ('error' in instanceIdResult) {
    return json({ error: 'Invalid instanceId' } satisfies ErrorResponse, { status: 400 });
  }
  const id = instanceIdResult.value;

  const instance = arrInstancesQueries.getById(id);
  if (!instance) {
    return json({ error: 'Instance not found' } satisfies ErrorResponse, { status: 404 });
  }

  let libraryQuery: LibraryQuery;
  try {
    libraryQuery = parseLibraryQuery(url);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Invalid query parameters' }, { status: 400 });
  }

  const cacheKey = buildArrLibraryCacheKey({ instanceId: id });

  const profilesByDatabase = await getProfilesByDatabase();

  try {
    if (instance.type === 'radarr') {
      try {
        validateSortKey('radarr', libraryQuery.sortKey);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Invalid sortKey' }, { status: 400 });
      }

      const cached = cache.get<RuntimeRadarrLibraryItem[]>(cacheKey);
      if (cached) {
        const paginated = applyLibraryQueryAndPagination(cached, libraryQuery, LIBRARY_SORT_KEYS_BY_TYPE.radarr);
        return json({
          type: 'radarr',
          items: paginated.items,
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      }

      const praxrrProfileNames = await getPraxrrProfileNames();
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as RadarrClient;
      try {
        const items = await client.getLibrary(praxrrProfileNames);
        cache.set(cacheKey, items, LIBRARY_CACHE_TTL);
        const paginated = applyLibraryQueryAndPagination(items, libraryQuery, LIBRARY_SORT_KEYS_BY_TYPE.radarr);

        await logger.info(`Fetched library for ${instance.name}`, {
          source: 'arr/library',
          meta: { instanceId: id, movieCount: items.length },
        });

        return json({
          type: 'radarr',
          items: paginated.items,
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      } finally {
        client.close();
      }
    } else if (instance.type === 'sonarr') {
      try {
        validateSortKey('sonarr', libraryQuery.sortKey);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Invalid sortKey' }, { status: 400 });
      }

      const cached = cache.get<RuntimeSonarrLibraryItem[]>(cacheKey);
      if (cached) {
        const paginated = applyLibraryQueryAndPagination(cached, libraryQuery, LIBRARY_SORT_KEYS_BY_TYPE.sonarr);
        return json({
          type: 'sonarr',
          items: paginated.items,
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      }

      const praxrrProfileNames = await getPraxrrProfileNames();
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as SonarrClient;
      try {
        const items = await client.getLibrary(praxrrProfileNames);
        cache.set(cacheKey, items, LIBRARY_CACHE_TTL);
        const paginated = applyLibraryQueryAndPagination(items, libraryQuery, LIBRARY_SORT_KEYS_BY_TYPE.sonarr);

        await logger.info(`Fetched library for ${instance.name}`, {
          source: 'arr/library',
          meta: { instanceId: id, seriesCount: items.length },
        });

        return json({
          type: 'sonarr',
          items: paginated.items,
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      } finally {
        client.close();
      }
    } else if (instance.type === 'lidarr') {
      try {
        validateSortKey('lidarr', libraryQuery.sortKey);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Invalid sortKey' }, { status: 400 });
      }

      const cached = cache.get<RuntimeLidarrLibraryItem[]>(cacheKey);
      if (cached) {
        const paginated = applyLibraryQueryAndPagination<RuntimeLidarrLibraryItem>(
          cached,
          libraryQuery,
          LIBRARY_SORT_KEYS_BY_TYPE.lidarr
        );
        // Lidarr schema uses placeholder type (additionalProperties) — satisfies deferred until schema fields are finalized
        return json({
          type: 'lidarr' as const,
          items: paginated.items as unknown as components['schemas']['LidarrLibraryItem'][],
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      }

      const praxrrProfileNames = await getPraxrrProfileNames();
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as LidarrClient;
      try {
        const items = await client.getLibrary(praxrrProfileNames);
        cache.set(cacheKey, items, LIBRARY_CACHE_TTL);
        const paginated = applyLibraryQueryAndPagination<RuntimeLidarrLibraryItem>(
          items,
          libraryQuery,
          LIBRARY_SORT_KEYS_BY_TYPE.lidarr
        );

        await logger.info(`Fetched library for ${instance.name}`, {
          source: 'arr/library',
          meta: { instanceId: id, albumCount: items.length },
        });

        // Lidarr schema uses placeholder type (additionalProperties) — satisfies deferred until schema fields are finalized
        return json({
          type: 'lidarr' as const,
          items: paginated.items as unknown as components['schemas']['LidarrLibraryItem'][],
          profilesByDatabase,
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalRecords: paginated.totalRecords,
          totalPages: paginated.totalPages,
          hasNext: paginated.hasNext,
        } satisfies LibraryResponse);
      } finally {
        client.close();
      }
    } else {
      return json({ error: `Unsupported instance type: ${instance.type}` } satisfies ErrorResponse, { status: 400 });
    }
  } catch (err) {
    await logger.error(`Failed to fetch library for ${instance.name}`, {
      source: 'arr/library',
      meta: { instanceId: id, error: err },
    });

    return json({ error: LIBRARY_FETCH_FAILED_MESSAGE, code: 'library_fetch_failed' } satisfies ErrorResponse, {
      status: 500,
    });
  }
};

/**
 * DELETE /api/v1/arr/library
 *
 * Invalidate the server-side library cache for an instance.
 *
 * Query params:
 * - instanceId: Arr instance ID (required)
 */
export const DELETE: RequestHandler = async ({ url }) => {
  const instanceId = url.searchParams.get('instanceId');

  if (!instanceId) {
    return json({ error: 'instanceId is required' } satisfies ErrorResponse, { status: 400 });
  }

  const instanceIdResult = parsePositiveInteger(instanceId, 'instanceId');
  if ('error' in instanceIdResult) {
    return json({ error: 'Invalid instanceId' } satisfies ErrorResponse, { status: 400 });
  }
  const id = instanceIdResult.value;

  cache.deleteByPrefix(getArrLibraryCachePrefix(id));

  return json({ success: true } satisfies components['schemas']['CacheInvalidatedResponse']);
};
