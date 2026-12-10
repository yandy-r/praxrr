import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import type { PCDCache } from '#pcd/index.ts';
import type { MigrationEntityCandidate, MigrationEntityStableIdentity } from '#pcd/migration/reader.ts';
import type { SkippedEntityNames } from '../entities/deserialize.ts';

export const ENTITY_OP_FILENAME_PREFIX = 'entities/';
const ENTITY_TABLE_BY_STABLE_KEY = {
  regular_expression_name: 'regular_expressions',
  custom_format_name: 'custom_formats',
  quality_profile_name: 'quality_profiles',
  radarr_naming_name: 'radarr_naming',
  sonarr_naming_name: 'sonarr_naming',
  lidarr_naming_name: 'lidarr_naming',
  radarr_media_settings_name: 'radarr_media_settings',
  sonarr_media_settings_name: 'sonarr_media_settings',
  lidarr_media_settings_name: 'lidarr_media_settings',
  radarr_quality_definitions_name: 'radarr_quality_definitions',
  sonarr_quality_definitions_name: 'sonarr_quality_definitions',
  lidarr_quality_definitions_name: 'lidarr_quality_definitions',
  metadata_profile_name: 'lidarr_metadata_profiles',
  delay_profile_name: 'delay_profiles',
} as const;
const ENTITY_KEY_SEPARATOR = '::';

type StableEntityTableKey = keyof typeof ENTITY_TABLE_BY_STABLE_KEY;
type ParsedPcdOpMetadata = {
  stable_key?: {
    key?: string;
    value?: string;
  };
  entity?: string;
  name?: string;
};

export type RepoOpIndex = {
  stableIdentityToOpIds: Map<string, number[]>;
  legacyIdentityToOpIds: Map<string, number[]>;
  filenamePrefixToOpIds: Map<string, number[]>;
};

function repoEntityFilenamePrefix(relativePath: string): string {
  return `${ENTITY_OP_FILENAME_PREFIX}${relativePath}`;
}

function opFilenamePrefix(filename: string): string {
  const hashIndex = filename.indexOf('#');
  if (hashIndex === -1) {
    return filename;
  }

  return filename.slice(0, hashIndex);
}

function stableIdentityLookupKey(identity: MigrationEntityStableIdentity): string {
  return `${identity.key}${ENTITY_KEY_SEPARATOR}${identity.value}`;
}

function legacyIdentityLookupKey(entityType: string, name: string): string {
  return `${entityType}${ENTITY_KEY_SEPARATOR}${name.toLowerCase()}`;
}

function parsePcdOpMetadata(rawMetadata: string | null): ParsedPcdOpMetadata | null {
  if (!rawMetadata) return null;
  try {
    return JSON.parse(rawMetadata) as ParsedPcdOpMetadata;
  } catch (_error) {
    return null;
  }
}

export function buildPublishedRepoBaseOpIndex(databaseId: number): RepoOpIndex {
  const ops = pcdOpsQueries.listByDatabaseAndOrigin(databaseId, 'base', {
    states: ['published'],
  });

  const stableIdentityToOpIds = new Map<string, number[]>();
  const legacyIdentityToOpIds = new Map<string, number[]>();
  const filenamePrefixToOpIds = new Map<string, number[]>();

  for (const op of ops) {
    if (op.filename && op.filename.startsWith(ENTITY_OP_FILENAME_PREFIX)) {
      const prefix = opFilenamePrefix(op.filename);
      const ids = filenamePrefixToOpIds.get(prefix);
      if (ids) {
        ids.push(op.id);
      } else {
        filenamePrefixToOpIds.set(prefix, [op.id]);
      }
    }

    const parsed = parsePcdOpMetadata(op.metadata);
    if (!parsed) continue;

    if (parsed.stable_key?.key && parsed.stable_key.value) {
      const key = stableIdentityLookupKey({
        key: parsed.stable_key.key,
        value: parsed.stable_key.value,
        kind: 'stable',
      });
      const ids = stableIdentityToOpIds.get(key);
      if (ids) {
        ids.push(op.id);
      } else {
        stableIdentityToOpIds.set(key, [op.id]);
      }
      continue;
    }

    if (parsed.entity && parsed.name) {
      const key = legacyIdentityLookupKey(parsed.entity, parsed.name);
      const ids = legacyIdentityToOpIds.get(key);
      if (ids) {
        ids.push(op.id);
      } else {
        legacyIdentityToOpIds.set(key, [op.id]);
      }
    }
  }

  return { stableIdentityToOpIds, legacyIdentityToOpIds, filenamePrefixToOpIds };
}

export function matchingPublishedRepoBaseOpIds(index: RepoOpIndex, candidate: MigrationEntityCandidate): number[] {
  const stableKey = stableIdentityLookupKey(candidate.stableIdentity);
  const legacyKey = legacyIdentityLookupKey(candidate.entityType, candidate.stableIdentity.value);
  const filenamePrefix = repoEntityFilenamePrefix(candidate.relativePath);

  const matched: number[] = [];
  const seen = new Set<number>();

  const stableMatchIds = index.stableIdentityToOpIds.get(stableKey);
  if (stableMatchIds) {
    for (const id of stableMatchIds) {
      if (!seen.has(id)) {
        seen.add(id);
        matched.push(id);
      }
    }
  }

  const legacyMatchIds = index.legacyIdentityToOpIds.get(legacyKey);
  if (legacyMatchIds) {
    for (const id of legacyMatchIds) {
      if (!seen.has(id)) {
        seen.add(id);
        matched.push(id);
      }
    }
  }

  const filenameMatchIds = index.filenamePrefixToOpIds.get(filenamePrefix);
  if (filenameMatchIds) {
    for (const id of filenameMatchIds) {
      if (!seen.has(id)) {
        seen.add(id);
        matched.push(id);
      }
    }
  }

  return matched;
}

function resolveEntityTableForStableKey(stableKey: string): string | null {
  if (Object.prototype.hasOwnProperty.call(ENTITY_TABLE_BY_STABLE_KEY, stableKey)) {
    return ENTITY_TABLE_BY_STABLE_KEY[stableKey as StableEntityTableKey];
  }

  return null;
}

export function hasBaseEntityByStableIdentity(cache: PCDCache, stableIdentity: MigrationEntityStableIdentity): boolean {
  const table = resolveEntityTableForStableKey(stableIdentity.key);
  if (!table) {
    return false;
  }

  const rawDb = cache.getRawDb();
  if (!rawDb || typeof rawDb.prepare !== 'function') {
    return false;
  }

  // Fold both sides with SQLite's built-in lower() (ASCII only) so the skip rule and
  // `conflictIdentityKey` agree on which names collide.
  const row = rawDb
    .prepare(`SELECT 1 AS exists_in_cache FROM ${table} WHERE lower(name) = lower(?) LIMIT 1`)
    .get(stableIdentity.value);

  return !!row;
}

export function createSkippedEntityNames(): SkippedEntityNames {
  return { regular_expressions: new Set(), custom_formats: new Set() };
}

/**
 * After the skip rule skipped `candidate`: when the import cache has no entity of that name, the
 * name is held only outside the base layer being imported (a user entity or a base draft), so record
 * its exact name. CF/QP deserializers drop references to recorded names instead of failing.
 * Only the referenceable tables (regular expressions, custom formats) are tracked.
 */
export function recordUserHeldSkip(
  skippedNames: SkippedEntityNames,
  candidate: MigrationEntityCandidate,
  importCache: PCDCache
): void {
  const target =
    candidate.entityType === 'regular_expression'
      ? skippedNames.regular_expressions
      : candidate.entityType === 'custom_format'
        ? skippedNames.custom_formats
        : null;
  if (target && !hasBaseEntityByStableIdentity(importCache, candidate.stableIdentity)) {
    target.add(candidate.stableIdentity.value);
  }
}
