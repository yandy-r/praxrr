/**
 * Load which quality profile ids an Arr instance still uses.
 *
 * The sources per app mirror the references that app itself checks before it
 * refuses to delete a quality profile:
 *
 * - Radarr: movies, import lists, collections
 * - Sonarr: series, import lists
 * - Lidarr: artists, import lists, root-folder defaults
 *
 * Dispatch is per `arrType` onto the concrete client class only — a sibling
 * app's client is never used as a fallback, because these endpoints are not
 * cross-Arr compatible. Any failed read, missing profile id or unknown type
 * returns null so the prune planner fails closed and blocks every QP candidate.
 */

import type { BaseArrClient } from '#arr/base.ts';
import { LidarrClient } from '#arr/clients/lidarr.ts';
import { RadarrClient } from '#arr/clients/radarr.ts';
import { SonarrClient } from '#arr/clients/sonarr.ts';
import { logger } from '#logger/logger.ts';

export async function loadInUseQualityProfileIds(client: BaseArrClient, arrType: string): Promise<Set<number> | null> {
  try {
    if (arrType === 'radarr') {
      if (!(client instanceof RadarrClient)) return null;
      const [movies, importLists, collections] = await Promise.all([
        client.getMovies(),
        client.getImportLists(),
        client.getCollections(),
      ]);
      return collectProfileIds([...movies, ...importLists, ...collections].map((item) => item.qualityProfileId));
    }
    if (arrType === 'sonarr') {
      if (!(client instanceof SonarrClient)) return null;
      const [series, importLists] = await Promise.all([client.getAllSeries(), client.getImportLists()]);
      return collectProfileIds([...series, ...importLists].map((item) => item.qualityProfileId));
    }
    if (arrType === 'lidarr') {
      if (!(client instanceof LidarrClient)) return null;
      const [artists, importLists, rootFolders] = await Promise.all([
        client.getArtists(),
        client.getImportLists(),
        client.getRootFolders(),
      ]);
      return collectProfileIds([
        ...[...artists, ...importLists].map((item) => item.qualityProfileId),
        ...rootFolders.map((folder) => folder.defaultQualityProfileId),
      ]);
    }
    return null;
  } catch (error) {
    void logger.warn('Failed to load in-use quality profile ids; blocking quality profile prunes', {
      source: 'Sync:Ownership',
      meta: {
        arrType,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    return null;
  }
}

/** Arr sends 0 for "no profile"; a missing or non-integer id means the payload cannot be trusted. */
function collectProfileIds(ids: readonly unknown[]): Set<number> {
  const inUse = new Set<number>();
  for (const id of ids) {
    if (typeof id !== 'number' || !Number.isInteger(id)) {
      throw new Error('Arr response is missing a quality profile id');
    }
    if (id > 0) inUse.add(id);
  }
  return inUse;
}
