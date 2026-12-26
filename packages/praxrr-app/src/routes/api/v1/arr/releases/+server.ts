import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import type { LidarrClient } from '#utils/arr/clients/lidarr.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import type { RadarrClient } from '#utils/arr/clients/radarr.ts';
import type { SonarrClient } from '#utils/arr/clients/sonarr.ts';
import {
  decodeSonarrFlags,
  groupRadarrReleases,
  groupSonarrReleases,
  sanitizeIndexerName,
  titleSimilarity,
  type GroupedRelease,
} from '#utils/arr/releaseImport.ts';
import type { ArrType, LidarrRelease } from '#utils/arr/types.ts';
import { logger } from '#logger/logger.ts';
import { parsePositiveInteger } from '#http/params.ts';

type ErrorResponse = components['schemas']['ErrorResponse'];

const RELEASES_FETCH_FAILED_MESSAGE = 'Failed to fetch releases. Check the server logs for details.';

function union<T>(arr1: T[], arr2: T[]): T[] {
  return [...new Set([...arr1, ...arr2])];
}

function groupLidarrReleases(releases: LidarrRelease[], titleThreshold = 0.9, sizeTolerance = 0.05): GroupedRelease[] {
  const groups: GroupedRelease[] = [];

  for (const release of releases) {
    const title = release.title?.trim() || release.guid?.trim() || 'Unknown Release';
    const size = typeof release.size === 'number' && Number.isFinite(release.size) ? release.size : 0;
    const indexer = sanitizeIndexerName(release.indexer?.trim() || 'Unknown Indexer');
    const flags = decodeSonarrFlags(
      typeof release.indexerFlags === 'number' && Number.isFinite(release.indexerFlags) ? release.indexerFlags : 0
    );

    const match = groups.find((group) => {
      const similarity = titleSimilarity(group.title, title);
      const sizeDiff = Math.abs(group.size - size) / Math.max(group.size, 1);
      return similarity > titleThreshold && sizeDiff < sizeTolerance;
    });

    if (match) {
      match.indexers = union(match.indexers, [indexer]);
      match.flags = union(match.flags, flags);
      match.occurrences++;
    } else {
      groups.push({
        title,
        size,
        indexers: [indexer],
        languages: [],
        flags,
        occurrences: 1,
      });
    }
  }

  return groups;
}

/**
 * GET /api/v1/arr/releases
 *
 * Search for releases from an Arr instance.
 * Triggers an interactive search and returns grouped/deduplicated results.
 *
 * Query params:
 * - instanceId: Arr instance ID (required)
 * - itemId: Movie ID (Radarr) or Series ID (Sonarr) (required)
 * - season: Season number for Sonarr (optional, defaults to 1)
 *
 * Note: For Sonarr, this searches the specified season and filters for season packs only.
 */
export const GET: RequestHandler = async ({ url }) => {
  const instanceId = url.searchParams.get('instanceId');
  const itemId = url.searchParams.get('itemId');
  const season = url.searchParams.get('season');

  if (!instanceId) {
    return json({ error: 'instanceId is required' }, { status: 400 });
  }

  if (!itemId) {
    return json({ error: 'itemId is required' }, { status: 400 });
  }

  const instanceIdResult = parsePositiveInteger(instanceId, 'instanceId');
  if ('error' in instanceIdResult) {
    return json({ error: 'Invalid instanceId' }, { status: 400 });
  }
  const instanceIdNum = instanceIdResult.value;

  const itemIdResult = parsePositiveInteger(itemId, 'itemId');
  if ('error' in itemIdResult) {
    return json({ error: 'Invalid itemId' }, { status: 400 });
  }
  const itemIdNum = itemIdResult.value;

  const instance = arrInstancesQueries.getById(instanceIdNum);
  if (!instance) {
    return json({ error: 'Instance not found' }, { status: 404 });
  }

  try {
    if (instance.type === 'radarr') {
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as RadarrClient;
      try {
        const releases = await client.getReleases(itemIdNum);
        const grouped = groupRadarrReleases(releases);
        return json({
          type: 'radarr',
          rawCount: releases.length,
          releases: grouped,
        });
      } finally {
        client.close();
      }
    } else if (instance.type === 'sonarr') {
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as SonarrClient;
      try {
        // Search specified season (default to 1) and filter for season packs
        const seasonNum = season ? parseInt(season, 10) : 1;
        const releases = await client.getSeasonPackReleases(itemIdNum, isNaN(seasonNum) ? 1 : seasonNum);
        const grouped = groupSonarrReleases(releases);
        return json({
          type: 'sonarr',
          rawCount: releases.length,
          releases: grouped,
        });
      } finally {
        client.close();
      }
    } else if (instance.type === 'lidarr') {
      const client = (await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url)) as LidarrClient;
      try {
        const releases = await client.getReleases(itemIdNum);
        const grouped = groupLidarrReleases(releases);
        return json({
          type: 'lidarr',
          rawCount: releases.length,
          releases: grouped,
        });
      } finally {
        client.close();
      }
    } else {
      return json({ error: `Unsupported instance type: ${instance.type}` }, { status: 400 });
    }
  } catch (err) {
    await logger.error('Failed to fetch releases', {
      source: 'arr/releases',
      meta: { instanceId: instanceIdNum, error: err },
    });
    return json({ error: RELEASES_FETCH_FAILED_MESSAGE, code: 'releases_fetch_failed' } satisfies ErrorResponse, {
      status: 500,
    });
  }
};
