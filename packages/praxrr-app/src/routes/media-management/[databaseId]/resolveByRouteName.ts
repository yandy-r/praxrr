import type { PCDCache } from '#pcd/index.ts';

/**
 * Look up a media-management config by its exact route name. Returns `null` when the cache is
 * unavailable or no config has that name. Route names are used as-is (no trimming or decoding),
 * so they stay exact sync lookup keys.
 */
export async function resolveByRouteName<T>(
  cache: PCDCache | null | undefined,
  routeName: string,
  read: (cache: PCDCache, name: string) => Promise<T | null | undefined>
): Promise<{ config: T; resolvedName: string } | null> {
  if (!cache) {
    return null;
  }

  const config = await read(cache, routeName);
  return config ? { config, resolvedName: routeName } : null;
}
