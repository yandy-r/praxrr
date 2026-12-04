import { PCDCache } from '../database/cache.ts';
import { validatePortableData } from '../entities/validate.ts';
import {
  generateRenamedName,
  resolveCollisionPolicy,
  type BundleCollisionOptions,
  type PcdBundle,
  type PcdBundleMissingRef,
} from '$shared/pcd/bundle.ts';
import type {
  EntityType,
  PortableCustomFormat,
  PortableEntityData,
  PortableQualityProfile,
} from '$shared/pcd/portable.ts';
import { sortBundleEntries } from './closure.ts';

export interface ImportedBundleEntity {
  entityType: EntityType;
  name: string;
}

export type BundleOutcomeAction = 'create' | 'skip' | 'rename' | 'overwrite' | 'error';

/**
 * Validate every entry's portable payload (the per-type shape checks the legacy import route
 * applies). Returns an error message or null.
 */
export function validateBundleEntries(bundle: PcdBundle): string | null {
  for (let index = 0; index < bundle.entities.length; index++) {
    const entry = bundle.entities[index];
    const prefix = `bundle.entities[${index}] (${entry.entityType})`;
    const error = validatePortableData(entry.entityType, entry.data as unknown as Record<string, unknown>);
    if (error) return `${prefix}: ${error}`;

    // Reference shape checks: malformed scores/patterns must surface as a 400 instead of a raw
    // TypeError during planning.
    if (entry.entityType === 'quality_profile') {
      const scores = (entry.data as PortableQualityProfile).customFormatScores;
      for (const [scoreIndex, score] of scores.entries()) {
        if (!score || typeof score !== 'object' || typeof score.customFormatName !== 'string') {
          return `${prefix}: customFormatScores[${scoreIndex}].customFormatName must be a non-empty string`;
        }
      }
    } else if (entry.entityType === 'custom_format') {
      const conditions = (entry.data as PortableCustomFormat).conditions;
      for (const [conditionIndex, condition] of conditions.entries()) {
        if (!condition || typeof condition !== 'object' || typeof condition.name !== 'string') {
          return `${prefix}: conditions[${conditionIndex}] must be an object with a name`;
        }
        if (condition.patterns !== undefined) {
          if (!Array.isArray(condition.patterns)) {
            return `${prefix}: conditions[${conditionIndex}].patterns must be an array`;
          }
          for (const [patternIndex, pattern] of condition.patterns.entries()) {
            if (!pattern || typeof pattern !== 'object' || typeof pattern.name !== 'string') {
              return `${prefix}: conditions[${conditionIndex}].patterns[${patternIndex}].name must be a non-empty string`;
            }
          }
        }
      }
    }
  }
  return null;
}

export const ENTITY_TABLES: Record<EntityType, string> = {
  delay_profile: 'delay_profiles',
  regular_expression: 'regular_expressions',
  custom_format: 'custom_formats',
  quality_profile: 'quality_profiles',
  radarr_naming: 'radarr_naming',
  sonarr_naming: 'sonarr_naming',
  lidarr_naming: 'lidarr_naming',
  radarr_media_settings: 'radarr_media_settings',
  sonarr_media_settings: 'sonarr_media_settings',
  lidarr_media_settings: 'lidarr_media_settings',
  radarr_quality_definitions: 'radarr_quality_definitions',
  sonarr_quality_definitions: 'sonarr_quality_definitions',
  lidarr_quality_definitions: 'lidarr_quality_definitions',
  lidarr_metadata_profile: 'lidarr_metadata_profiles',
};

/** lowercased name -> actual stored name, for one entity type. */
export function readExistingNames(cache: PCDCache, entityType: EntityType): Map<string, string> {
  const table = ENTITY_TABLES[entityType];
  const rows = cache.query<{ name: string }>(`SELECT DISTINCT name FROM ${table}`);
  return new Map(rows.map((row) => [row.name.toLowerCase(), row.name]));
}

export interface PlannedEntity {
  entityType: EntityType;
  name: string;
  finalName: string;
  action: Exclude<BundleOutcomeAction, 'error'>;
  /** Stored name of the colliding entity (overwrite / skip / rename). */
  existingName: string | null;
  /** Payload to write: renamed and with references rewritten. */
  data: PortableEntityData;
  /** Indexes into `missingReferences` owned by this entity (non-empty => excluded from execution). */
  hasMissingRefs: boolean;
}

export interface BundlePlan {
  entities: PlannedEntity[];
  imported: ImportedBundleEntity[];
  missingReferences: PcdBundleMissingRef[];
}

/** Every portable payload carries a non-empty string `name` (validated before planning). */
function entityName(data: PortableEntityData): string {
  return data.name;
}

/**
 * Resolve a reference to the exact stored (or renamed-to) name, case-insensitively. Returns null
 * when the reference resolves nowhere.
 */
function canonicalName(resolvable: Map<string, string>, name: string): string | null {
  return resolvable.get(name.toLowerCase()) ?? null;
}

function lowerSet(values: Iterable<string>): Set<string> {
  const set = new Set<string>();
  for (const value of values) set.add(value.toLowerCase());
  return set;
}

/**
 * Resolve actions, rename propagation and unresolved references for `bundle` against `cache`.
 * Pure with respect to the cache (reads only).
 */
export function planBundle(cache: PCDCache, bundle: PcdBundle, collisions: BundleCollisionOptions): BundlePlan {
  const entries = sortBundleEntries(bundle.entities);
  const existingByType = new Map<EntityType, Map<string, string>>();
  const existingFor = (entityType: EntityType) => {
    let names = existingByType.get(entityType);
    if (!names) {
      names = readExistingNames(cache, entityType);
      existingByType.set(entityType, names);
    }
    return names;
  };

  // Pass 1: actions and final names. Renamed names must also avoid names already claimed by
  // other renamed bundle entities of the same type.
  const claimedByType = new Map<EntityType, Set<string>>();
  const claimedFor = (entityType: EntityType) => {
    let claimed = claimedByType.get(entityType);
    if (!claimed) {
      claimed = new Set<string>();
      claimedByType.set(entityType, claimed);
    }
    return claimed;
  };
  for (const entry of entries) {
    claimedFor(entry.entityType).add(entityName(entry.data).toLowerCase());
  }

  const decisions = entries.map((entry) => {
    const name = entityName(entry.data);
    const existingName = existingFor(entry.entityType).get(name.toLowerCase()) ?? null;
    if (existingName === null) {
      return { entry, name, finalName: name, action: 'create' as const, existingName };
    }
    const policy = resolveCollisionPolicy(collisions, entry.entityType, name);
    if (policy === 'skip') return { entry, name, finalName: existingName, action: 'skip' as const, existingName };
    if (policy === 'overwrite') {
      return { entry, name, finalName: existingName, action: 'overwrite' as const, existingName };
    }
    const taken = lowerSet([...existingFor(entry.entityType).keys(), ...claimedFor(entry.entityType)]);
    const finalName = generateRenamedName(name, taken);
    claimedFor(entry.entityType).add(finalName.toLowerCase());
    return { entry, name, finalName, action: 'rename' as const, existingName };
  });

  const renames = new Map<EntityType, Map<string, string>>();
  for (const decision of decisions) {
    if (decision.action !== 'rename') continue;
    const map = renames.get(decision.entry.entityType) ?? new Map<string, string>();
    map.set(decision.name.toLowerCase(), decision.finalName);
    renames.set(decision.entry.entityType, map);
  }
  // Bundle entries that were renamed also resolve references to their renamed name.
  const bundleTargets = new Map<EntityType, Map<string, string>>();
  for (const decision of decisions) {
    if (decision.action === 'skip') continue;
    const map = bundleTargets.get(decision.entry.entityType) ?? new Map<string, string>();
    map.set(decision.name.toLowerCase(), decision.finalName);
    bundleTargets.set(decision.entry.entityType, map);
  }
  // Reference resolution targets: renamed names for in-bundle entities and the exact stored names
  // for entities already in the database — both keyed by lowercase. References are rewritten to the
  // resolved name so a case mismatch against the target database never becomes an FK failure.
  const referenceTargets = new Map<EntityType, Map<string, string>>();
  const referenceTargetFor = (entityType: EntityType): Map<string, string> => {
    let targets = referenceTargets.get(entityType);
    if (targets) return targets;
    targets = new Map<string, string>();
    for (const [lower, stored] of existingFor(entityType)) targets.set(lower, stored);
    // Bundle entries resolve to their final name (renamed when renamed, skipped keeps existing).
    for (const [lower, final] of bundleTargets.get(entityType) ?? []) {
      targets.set(lower, final);
    }
    referenceTargets.set(entityType, targets);
    return targets;
  };
  const resolveReference = (entityType: EntityType, name: string): string | null =>
    canonicalName(referenceTargetFor(entityType), name);

  // Pass 2: payload rewriting and missing references.
  const missingReferences: PcdBundleMissingRef[] = [];
  const entities: PlannedEntity[] = decisions.map((decision) => {
    const { entry, name, finalName, action, existingName } = decision;
    const data = structuredClone(entry.data) as PortableEntityData;
    data.name = finalName;
    let hasMissingRefs = false;
    const reportMissing = (toType: EntityType, toName: string) => {
      if (action === 'skip') return;
      hasMissingRefs = true;
      missingReferences.push({ fromType: entry.entityType, fromName: name, toType, toName });
    };

    if (entry.entityType === 'quality_profile') {
      for (const score of (data as PortableQualityProfile).customFormatScores) {
        const resolved = resolveReference('custom_format', score.customFormatName);
        if (resolved === null) reportMissing('custom_format', score.customFormatName);
        else score.customFormatName = resolved;
      }
    } else if (entry.entityType === 'custom_format') {
      for (const condition of (data as PortableCustomFormat).conditions) {
        for (const pattern of condition.patterns ?? []) {
          const resolved = resolveReference('regular_expression', pattern.name);
          if (resolved === null) reportMissing('regular_expression', pattern.name);
          else pattern.name = resolved;
        }
      }
    }

    return { entityType: entry.entityType, name, finalName, action, existingName, data, hasMissingRefs };
  });

  const imported = entities
    .filter((entity) => entity.action !== 'skip')
    .map((entity) => ({ entityType: entity.entityType, name: entity.finalName }));
  return { entities, imported, missingReferences };
}
