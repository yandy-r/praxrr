/**
 * Records which op created the profile a user op targets.
 *
 * A YAML entity import rewrites a profile's create op in place, so an upstream rename leaves no
 * rename op behind and the user op's names no longer find the profile. The creating op survives
 * the rename, so a conflict override can still locate the profile through it (YAN-3537).
 */

import type { PCDCache } from '../database/cache.ts';
import type { SelectableProfileTable } from '../database/cacheBase.ts';
import type { OperationMetadata } from '../core/types.ts';

const PROFILE_TABLES: Readonly<Record<string, SelectableProfileTable>> = {
  quality_profile: 'quality_profiles',
  delay_profile: 'delay_profiles',
};

/** The profile table for a quality or delay profile `entity`, otherwise `undefined`. */
export function profileTableForEntity(entity: string | undefined): SelectableProfileTable | undefined {
  return entity !== undefined && Object.hasOwn(PROFILE_TABLES, entity) ? PROFILE_TABLES[entity] : undefined;
}

/**
 * `metadata` with `originOpId` set to the op that created the targeted profile, looked up in
 * `cache` (the state the op is written against) by the profile's name before the op. Returned
 * unchanged for creates, other entities, or when the origin is unknown.
 */
export function withProfileOrigin(
  metadata: OperationMetadata | undefined,
  cache: PCDCache | null | undefined
): OperationMetadata | undefined {
  if (!metadata || metadata.originOpId !== undefined || metadata.operation === 'create') return metadata;
  const table = profileTableForEntity(metadata.entity);
  if (!table || !cache?.isBuilt()) return metadata;

  const name = metadata.stableKey?.value ?? metadata.previousName ?? metadata.name;
  const originOpId = cache.getProfileOrigins(table).get(name);
  return typeof originOpId === 'number' ? { ...metadata, originOpId } : metadata;
}
