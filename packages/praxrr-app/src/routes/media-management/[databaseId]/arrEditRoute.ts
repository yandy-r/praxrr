import type { PCDCache } from '#pcd/index.ts';
import { pcdManager } from '#pcd/index.ts';

/**
 * Shared plumbing for the `[arrType]/[name]` media-management edit routes (naming, media
 * settings, quality definitions). Each route keeps its own explicit per-`arr_type` handler map;
 * this module only resolves the route params against that map and the PCD cache.
 */

type EditParams = Partial<Record<'databaseId' | 'arrType' | 'name', string>>;

export type EditTarget<M> =
  | { ok: true; databaseId: number; arrType: keyof M & string; handlers: M[keyof M]; cache: PCDCache; name: string }
  | { ok: false; status: 400 | 404 | 500; message: string };

/**
 * Resolve an edit route's params. The `arrType` must be an own key of `handlerMap`: anything
 * else is a 404, so no Arr app ever falls back to a sibling's handlers. Route names are used
 * as-is (no trimming or decoding), so they stay exact sync lookup keys.
 */
export function resolveEditTarget<M extends Record<string, unknown>>(params: EditParams, handlerMap: M): EditTarget<M> {
  const { databaseId, arrType, name } = params;

  if (!databaseId || !arrType || !name) {
    return { ok: false, status: 400, message: 'Missing parameters' };
  }

  if (!Object.hasOwn(handlerMap, arrType)) {
    return { ok: false, status: 404, message: 'Unknown Arr type' };
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    return { ok: false, status: 400, message: 'Invalid database ID' };
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    return { ok: false, status: 500, message: 'Database cache not available' };
  }

  return {
    ok: true,
    databaseId: currentDatabaseId,
    arrType: arrType as keyof M & string,
    handlers: handlerMap[arrType as keyof M],
    cache,
    name,
  };
}
