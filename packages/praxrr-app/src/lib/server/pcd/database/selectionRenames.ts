/**
 * Carries quality/delay profile renames over to the Arr sync selections.
 *
 * Selections reference a profile by `(database_id, profile_name)`, so any recompile that changes a
 * profile's name (conflict override or align, upstream pull, revert of a local rename) would leave
 * them pointing at a name that no longer exists. `withSelectionRenames` compares the selected
 * profiles before and after such a change and follows the ones that were renamed.
 *
 * Only a selection whose name is gone, or was taken over by another renamed profile (A to B while B
 * became C), is touched, and only when its successor is unambiguous:
 *   1. the profile created by the same op (same upstream entity file, or same local create op) now
 *      has another name; or
 *   2. exactly one newly added profile has identical content. An export names entity files after the
 *      entity, so a published rename usually arrives as a removed file plus an added one.
 * Anything else is treated as an intentional removal: the selection stays and sync reports the skip.
 *
 * Comparison needs the previously registered cache, so a rename picked up by the first compile after
 * a restart (or after an invalidated cache) is not followed.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { logger } from '#logger/logger.ts';
import type { PCDCache } from './cache.ts';
import type { SelectableProfileTable } from './cacheBase.ts';
import { getRegisteredCache } from './registry.ts';

interface ProfileKind {
  entityType: 'quality_profile' | 'delay_profile';
  table: SelectableProfileTable;
  listSelected(databaseId: number): string[];
  rename(databaseId: number, renames: ReadonlyMap<string, string>): number;
}

const PROFILE_KINDS: readonly ProfileKind[] = [
  {
    entityType: 'quality_profile',
    table: 'quality_profiles',
    listSelected: (databaseId) => arrSyncQueries.listSelectedQualityProfileNames(databaseId),
    rename: (databaseId, renames) => arrSyncQueries.renameSelectedQualityProfiles(databaseId, renames),
  },
  {
    entityType: 'delay_profile',
    table: 'delay_profiles',
    listSelected: (databaseId) => arrSyncQueries.listSelectedDelayProfileNames(databaseId),
    rename: (databaseId, renames) => arrSyncQueries.renameSelectedDelayProfiles(databaseId, renames),
  },
];

interface SelectedProfile {
  name: string;
  originOpId: number | null;
  content: string;
}

interface KindSnapshot {
  kind: ProfileKind;
  /** Every profile in the cache with its creating op, to recognise added and renamed ones later. */
  origins: ReadonlyMap<string, number | null>;
  selected: SelectedProfile[];
}

/** Database ids whose change is already being observed by an outer scope in this async context. */
const activeScopes = new AsyncLocalStorage<ReadonlySet<number>>();

/** A profile's portable content without its name. */
async function profileContent(cache: PCDCache, kind: ProfileKind, name: string): Promise<string> {
  // Imported lazily: the entity modules import the compiler, which imports this module.
  const { serializeEntityPortable } = await import('#pcd/migration/converter.ts');
  const { name: _name, ...content } = await serializeEntityPortable(kind.entityType, cache, name);
  return JSON.stringify(content);
}

async function captureSelectedProfiles(databaseId: number): Promise<KindSnapshot[]> {
  const cache = getRegisteredCache(databaseId);
  if (!cache?.isBuilt()) return [];

  const snapshots: KindSnapshot[] = [];
  for (const kind of PROFILE_KINDS) {
    const selectedNames = kind.listSelected(databaseId);
    if (selectedNames.length === 0) continue;

    const origins = cache.getProfileOrigins(kind.table);
    const selected: SelectedProfile[] = [];
    for (const name of selectedNames) {
      if (!origins.has(name)) continue;
      selected.push({
        name,
        originOpId: origins.get(name) ?? null,
        content: await profileContent(cache, kind, name),
      });
    }
    if (selected.length > 0) snapshots.push({ kind, origins, selected });
  }
  return snapshots;
}

/** Whether `name` still exists but now belongs to a profile that had another name before. */
function isNameTakenOver(
  name: string,
  before: ReadonlyMap<string, number | null>,
  after: ReadonlyMap<string, number | null>
): boolean {
  const originOpId = after.get(name) ?? null;
  if (originOpId === null || originOpId === before.get(name)) return false;
  return [...before.values()].includes(originOpId);
}

async function findSuccessor(
  cache: PCDCache,
  snapshot: KindSnapshot,
  profile: SelectedProfile,
  origins: ReadonlyMap<string, number | null>
): Promise<string | null> {
  if (profile.originOpId !== null) {
    for (const [name, originOpId] of origins) {
      if (originOpId === profile.originOpId) return name;
    }
  }

  const matches: string[] = [];
  for (const name of origins.keys()) {
    if (snapshot.origins.has(name)) continue;
    if ((await profileContent(cache, snapshot.kind, name)) === profile.content) matches.push(name);
  }
  return matches.length === 1 ? matches[0] : null;
}

async function followRenames(databaseId: number, snapshots: readonly KindSnapshot[]): Promise<void> {
  const cache = getRegisteredCache(databaseId);
  if (!cache?.isBuilt()) return;

  for (const snapshot of snapshots) {
    const { kind } = snapshot;
    const origins = cache.getProfileOrigins(kind.table);
    const renames = new Map<string, string>();
    for (const profile of snapshot.selected) {
      if (origins.has(profile.name) && !isNameTakenOver(profile.name, snapshot.origins, origins)) continue;

      const newName = await findSuccessor(cache, snapshot, profile, origins);
      if (newName === null) {
        await logger.warn('Selected profile was removed from its database; its sync selection was not changed', {
          source: 'PCDSelectionRenames',
          meta: { databaseId, entity: kind.entityType, name: profile.name },
        });
        continue;
      }
      renames.set(profile.name, newName);
    }
    if (renames.size === 0) continue;

    const updated = kind.rename(databaseId, renames);
    await logger.info('Updated sync selections after profile renames', {
      source: 'PCDSelectionRenames',
      meta: { databaseId, entity: kind.entityType, renames: Object.fromEntries(renames), updated },
    });
  }
}

/**
 * Run `fn` (which recompiles `databaseId`) and carry any profile rename it caused over to the sync
 * selections. Nested calls for the same database defer to the outermost one, so only the settled
 * result counts, never the intermediate states of an override attempt. Nothing is propagated when
 * `fn` throws, and a propagation failure is logged rather than failing the already completed `fn`.
 */
export async function withSelectionRenames<T>(databaseId: number, fn: () => Promise<T>): Promise<T> {
  const active = activeScopes.getStore();
  if (active?.has(databaseId)) return fn();

  const logFailure = (error: unknown): Promise<void> =>
    logger.error('Failed to propagate profile renames to sync selections', {
      source: 'PCDSelectionRenames',
      meta: { databaseId, error: String(error) },
    });

  let snapshots: KindSnapshot[] = [];
  try {
    snapshots = await captureSelectedProfiles(databaseId);
  } catch (error) {
    await logFailure(error);
  }

  const result = await activeScopes.run(new Set([...(active ?? []), databaseId]), fn);

  if (snapshots.length > 0) {
    try {
      await followRenames(databaseId, snapshots);
    } catch (error) {
      await logFailure(error);
    }
  }
  return result;
}
