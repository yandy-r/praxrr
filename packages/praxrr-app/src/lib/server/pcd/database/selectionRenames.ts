/**
 * Carries profile and config renames over to the Arr sync selections: quality and delay profiles,
 * Lidarr metadata profiles, and the naming, media settings and quality definitions configs of each
 * Arr app ("profiles" below).
 *
 * Selections reference a profile by `(database_id, profile_name)`, so any recompile that changes a
 * profile's name (conflict override or align, upstream pull, revert of a local rename) would leave
 * them pointing at a name that no longer exists. `withSelectionRenames` compares the selected
 * profiles before and after such a change and follows the ones that were renamed.
 *
 * A selection follows its profile, not the name, so a reused name never captures it:
 *   1. the profile created by the same op (same upstream entity file, or same local create op) is the
 *      same profile, whatever its name is now;
 *   2. if that op is gone, and no profile kept the name, the successor is the only newly added
 *      profile with identical content, provided no other removed profile (selected or not) matches
 *      it. An export names entity files after the entity, so a published rename usually arrives as a
 *      removed file plus an added one.
 * Anything else is treated as an intentional removal: the selection stays and sync reports the skip.
 *
 * Comparison needs the previously registered cache, so a rename picked up by the first compile after
 * a restart (or after an invalidated cache) is not followed.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { arrSyncSelectionRenameQueries } from '#db/queries/arrSyncSelectionRenames.ts';
import type { MediaManagementSection } from '#db/queries/arrSyncSelectionHelpers.ts';
import type { EntityType } from '#shared/pcd/portable.ts';
import { logger } from '#logger/logger.ts';
import type { PCDCache } from './cache.ts';
import type { SelectableProfileTable } from './cacheBase.ts';
import { getRegisteredCache } from './registry.ts';

interface ProfileKind {
  entityType: EntityType;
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
  {
    entityType: 'lidarr_metadata_profile',
    table: 'lidarr_metadata_profiles',
    listSelected: (databaseId) => arrSyncSelectionRenameQueries.listSelectedMetadataProfileNames(databaseId),
    rename: (databaseId, renames) => arrSyncSelectionRenameQueries.renameSelectedMetadataProfiles(databaseId, renames),
  },
  ...mediaManagementKinds('radarr'),
  ...mediaManagementKinds('sonarr'),
  ...mediaManagementKinds('lidarr'),
];

/**
 * The naming, media settings and quality definitions kinds of one Arr app. Their tables are per app,
 * so each kind reads and renames only the selections of instances of that app.
 */
function mediaManagementKinds(arrType: 'radarr' | 'sonarr' | 'lidarr'): ProfileKind[] {
  const sections: ReadonlyArray<[MediaManagementSection, EntityType, SelectableProfileTable]> = [
    ['naming', `${arrType}_naming`, `${arrType}_naming`],
    ['mediaSettings', `${arrType}_media_settings`, `${arrType}_media_settings`],
    ['qualityDefinitions', `${arrType}_quality_definitions`, `${arrType}_quality_definitions`],
  ];
  return sections.map(([section, entityType, table]) => ({
    entityType,
    table,
    listSelected: (databaseId) =>
      arrSyncSelectionRenameQueries.listSelectedMediaManagementNames(databaseId, section, arrType),
    rename: (databaseId, renames) =>
      arrSyncSelectionRenameQueries.renameSelectedMediaManagement(databaseId, section, arrType, renames),
  }));
}

interface ProfileState {
  name: string;
  selected: boolean;
  originOpId: number | null;
  content: string;
}

interface KindSnapshot {
  kind: ProfileKind;
  /** Every profile in the cache with its creating op, to recognise added and renamed ones later. */
  origins: ReadonlyMap<string, number | null>;
  profiles: ProfileState[];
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

async function captureProfiles(databaseId: number): Promise<KindSnapshot[]> {
  const cache = getRegisteredCache(databaseId);
  if (!cache?.isBuilt()) return [];

  const snapshots: KindSnapshot[] = [];
  for (const kind of PROFILE_KINDS) {
    const selectedNames = new Set(kind.listSelected(databaseId));
    const origins = cache.getProfileOrigins(kind.table);
    if (![...origins.keys()].some((name) => selectedNames.has(name))) continue;

    const profiles: ProfileState[] = [];
    for (const [name, originOpId] of origins) {
      const content = await profileContent(cache, kind, name);
      profiles.push({ name, selected: selectedNames.has(name), originOpId, content });
    }
    snapshots.push({ kind, origins, profiles });
  }
  return snapshots;
}

type Origins = ReadonlyMap<string, number | null>;

/** Whether the profile now called `name` is one that existed before under another name. */
function isRenamedProfile(name: string, before: Origins, after: Origins): boolean {
  const originOpId = after.get(name) ?? null;
  if (originOpId === null || originOpId === before.get(name)) return false;
  return [...before.values()].includes(originOpId);
}

/** Old name to new name for every selected profile whose successor is unambiguous. */
async function findRenames(
  cache: PCDCache,
  { kind, profiles, origins: before }: KindSnapshot,
  after: Origins
): Promise<{ renames: Map<string, string>; removed: string[] }> {
  const renames = new Map<string, string>();
  const unmatched: ProfileState[] = [];
  for (const profile of profiles) {
    const successor =
      profile.originOpId === null
        ? undefined
        : [...after].find(([, originOpId]) => originOpId === profile.originOpId)?.[0];
    if (successor !== undefined) {
      if (profile.selected && successor !== profile.name) renames.set(profile.name, successor);
    } else if (!after.has(profile.name) || isRenamedProfile(profile.name, before, after)) {
      unmatched.push(profile);
    }
  }
  if (!unmatched.some((profile) => profile.selected)) return { renames, removed: [] };

  const addedByContent = new Map<string, string[]>();
  for (const name of after.keys()) {
    if (before.has(name) || isRenamedProfile(name, before, after)) continue;
    const content = await profileContent(cache, kind, name);
    addedByContent.set(content, [...(addedByContent.get(content) ?? []), name]);
  }

  const removed: string[] = [];
  for (const profile of unmatched) {
    if (!profile.selected) continue;
    const candidates = addedByContent.get(profile.content) ?? [];
    const claims = unmatched.filter((other) => other.content === profile.content).length;
    if (candidates.length === 1 && claims === 1) renames.set(profile.name, candidates[0]);
    else removed.push(profile.name);
  }
  return { renames, removed };
}

async function followRenames(databaseId: number, snapshots: readonly KindSnapshot[]): Promise<void> {
  const cache = getRegisteredCache(databaseId);
  if (!cache?.isBuilt()) return;

  for (const snapshot of snapshots) {
    const { kind } = snapshot;
    const { renames, removed } = await findRenames(cache, snapshot, cache.getProfileOrigins(kind.table));
    if (removed.length > 0) {
      await logger.warn('Selected profiles were removed from their database; their sync selections were not changed', {
        source: 'PCDSelectionRenames',
        meta: { databaseId, entity: kind.entityType, names: removed },
      });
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
    snapshots = await captureProfiles(databaseId);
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
