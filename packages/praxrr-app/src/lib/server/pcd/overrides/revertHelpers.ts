/**
 * Local overrides revert/undo: shared helpers.
 */

import { databaseInstancesQueries, type DatabaseInstance } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import { getCache } from '../database/registry.ts';
import { ResolvedConfigDatabaseNotFoundError } from '../resolved/layers.ts';
import { entityKeyOf } from './identity.ts';
import type { EntityGroup, EntityRef } from './types.ts';

export const sortedUnique = (ids: Iterable<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);

export function listPublishedUserOps(databaseId: number): PcdOp[] {
  return pcdOpsQueries.listByDatabaseAndOrigin(databaseId, 'user', { states: ['published'] });
}

export function distinctRefs(refs: Iterable<EntityRef>): EntityRef[] {
  const byKey = new Map<string, EntityRef>();
  for (const ref of refs) {
    byKey.set(entityKeyOf(ref.entityType, ref.arrType, ref.name), { ...ref });
  }
  return [...byKey.values()];
}

export function buildOpRefIndex(entities: ReadonlyMap<string, EntityGroup>): Map<number, EntityRef> {
  const index = new Map<number, EntityRef>();
  for (const group of entities.values()) {
    for (const op of group.ops) index.set(op.id, group.ref);
  }
  return index;
}

export function requireReadyDatabase(databaseId: number): DatabaseInstance {
  const instance = databaseInstancesQueries.getById(databaseId);
  // A missing, disabled or unbuilt database maps to 400 `Database not found` per the API contract.
  if (!instance || !instance.enabled || !getCache(databaseId)?.isBuilt()) {
    throw new ResolvedConfigDatabaseNotFoundError(databaseId);
  }
  return instance;
}

/**
 * Dynamic import is required: `conflicts/override.ts` imports `#pcd/index.ts`, which re-exports this
 * module, so a static import would create a load-order cycle (same pattern as `database/compiler.ts`).
 */
export async function withLock<T>(databaseId: number, fn: () => Promise<T>): Promise<T> {
  const { withDatabaseOverrideLock } = await import('../conflicts/override.ts');
  return withDatabaseOverrideLock(databaseId, fn);
}
