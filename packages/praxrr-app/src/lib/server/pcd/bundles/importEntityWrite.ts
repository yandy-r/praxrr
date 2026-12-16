import { PCDCache } from '../database/cache.ts';
import { getCache } from '../database/registry.ts';
import { currentWriteContext } from '../ops/writerContext.ts';
import { deserializeByEntityType } from '../entities/deserialize.ts';
import {
  normalizeLidarrMetadataProfileReleaseStatusRows,
  normalizeLidarrMetadataProfileTypeRows,
} from '../entities/metadataProfiles/normalize.ts';
import * as cfQueries from '../entities/customFormats/index.ts';
import * as delayProfileQueries from '../entities/delayProfiles/index.ts';
import * as metadataProfileQueries from '../entities/metadataProfiles/index.ts';
import * as mediaSettingsQueries from '../entities/mediaManagement/media-settings/index.ts';
import * as namingQueries from '../entities/mediaManagement/naming/index.ts';
import * as qualityDefinitionQueries from '../entities/mediaManagement/quality-definitions/index.ts';
import * as qpQueries from '../entities/qualityProfiles/index.ts';
import * as regexQueries from '../entities/regularExpressions/index.ts';
import type { OperationLayer } from '../core/types.ts';
import type {
  EntityType,
  PortableCustomFormat,
  PortableDelayProfile,
  PortableLidarrMetadataProfile,
  PortableLidarrNaming,
  PortableMediaSettings,
  PortableQualityDefinitions,
  PortableQualityProfile,
  PortableRadarrNaming,
  PortableRegularExpression,
  PortableSonarrNaming,
} from '#shared/pcd/portable.ts';
import { ENTITY_TABLES, type PlannedEntity } from './importPlan.ts';

function assertWriteOk(result: unknown, context: string): void {
  if (isFailedWriteResult(result)) {
    throw new Error(result.error || `${context} failed`);
  }
}

function requireCache(databaseId: number): PCDCache {
  const cache = getCache(databaseId);
  if (!cache) throw new Error('Database cache not available');
  return cache;
}

async function rowIdByName(cache: PCDCache, entityType: EntityType, name: string): Promise<number> {
  const table = ENTITY_TABLES[entityType];
  const row = cache.queryOne<{ id: number }>(`SELECT id FROM ${table} WHERE name = ?`, name);
  if (!row) throw new Error(`${entityType} "${name}" not found`);
  return row.id;
}

/** Write one planned entity (create / rename / overwrite). `skip` is never executed. */
export async function executeEntity(databaseId: number, layer: OperationLayer, planned: PlannedEntity): Promise<void> {
  if (planned.action === 'overwrite') {
    await overwriteEntity(databaseId, layer, planned);
    return;
  }
  const result = await deserializeByEntityType({
    databaseId,
    cache: requireCache(databaseId),
    layer,
    entityType: planned.entityType,
    data: planned.data,
  });
  assertWriteOk(result, `Create ${planned.entityType} "${planned.finalName}"`);
}

/**
 * Update an existing entity in place with value-guarded update handlers (never delete + create).
 * Local data absent from the bundle (for example extra quality profile scores) is left untouched.
 *
 * In a deferred base-layer apply the whole overwrite reads the schema + base state: base drafts
 * replay below tweaks and user ops, so guards built from the merged cache would miss any field a
 * tweak or user op changed, and the draft would silently update nothing.
 */
async function overwriteEntity(databaseId: number, layer: OperationLayer, planned: PlannedEntity): Promise<void> {
  const name = planned.existingName;
  if (name === null) throw new Error(`Cannot overwrite ${planned.entityType} "${planned.name}": no existing entity`);
  const baseReplay = layer === 'base' ? currentWriteContext()?.baseReplay : undefined;
  if (!baseReplay) {
    await overwriteExistingEntity(databaseId, layer, planned, name);
    return;
  }
  await baseReplay.withBaseState(async () => {
    const table = ENTITY_TABLES[planned.entityType];
    if (!requireCache(databaseId).queryOne(`SELECT 1 AS found FROM ${table} WHERE name = ? LIMIT 1`, name)) {
      throw new Error(
        `Overwrite ${planned.entityType} "${name}": not in the base layer (a tweak or user op created or renamed it)`
      );
    }
    await overwriteExistingEntity(databaseId, layer, planned, name);
  });
}

async function overwriteExistingEntity(
  databaseId: number,
  layer: OperationLayer,
  planned: PlannedEntity,
  name: string
): Promise<void> {
  const label = `Overwrite ${planned.entityType} "${name}"`;
  const base = { databaseId, layer };

  switch (planned.entityType) {
    case 'delay_profile': {
      const portable = planned.data as PortableDelayProfile;
      const cache = requireCache(databaseId);
      const current = await delayProfileQueries.getByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(await delayProfileQueries.update({ ...base, cache, current, input: { ...portable, name } }), label);
      return;
    }
    case 'regular_expression': {
      const portable = planned.data as PortableRegularExpression;
      const cache = requireCache(databaseId);
      const current = await regexQueries.get(cache, await rowIdByName(cache, 'regular_expression', name));
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await regexQueries.update({
          ...base,
          cache,
          current,
          input: {
            name,
            pattern: portable.pattern,
            tags: portable.tags,
            description: portable.description,
            regex101Id: portable.regex101Id,
          },
        }),
        label
      );
      return;
    }
    case 'custom_format': {
      const portable = planned.data as PortableCustomFormat;
      let cache = requireCache(databaseId);
      const current = await cfQueries.general(cache, await rowIdByName(cache, 'custom_format', name));
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await cfQueries.updateGeneral({
          ...base,
          cache,
          current,
          input: {
            name,
            description: portable.description ?? '',
            includeInRename: portable.includeInRename,
            tags: portable.tags,
          },
        }),
        label
      );

      cache = requireCache(databaseId);
      const originalConditions = await cfQueries.getConditionsForEvaluation(cache, name);
      assertWriteOk(
        await cfQueries.updateConditions({
          ...base,
          cache,
          formatName: name,
          originalConditions,
          conditions: portable.conditions,
        }),
        label
      );

      // Tests: replace the stored set with the bundle set (keyed by lowercased title + type).
      // Deletes run first so cancelOutCreate can drop a same-bundle create of a removed test.
      const testKey = (title: string, type: string) => `${title.toLowerCase()}\u0000${type}`;
      const stored = await cfQueries.listTests(requireCache(databaseId), name);
      const storedByKey = new Map(stored.map((test) => [testKey(test.title, test.type), test]));
      const wantedKeys = new Set<string>();
      for (const test of portable.tests) wantedKeys.add(testKey(test.title, test.type));
      for (const [key, existing] of storedByKey) {
        if (!wantedKeys.has(key)) {
          assertWriteOk(await cfQueries.deleteTest({ ...base, formatName: name, current: existing }), label);
        }
      }
      for (const test of portable.tests) {
        const key = testKey(test.title, test.type);
        const input = {
          title: test.title,
          type: test.type,
          should_match: test.shouldMatch,
          description: test.description,
        };
        const existing = storedByKey.get(key);
        if (!existing) {
          assertWriteOk(await cfQueries.createTest({ ...base, formatName: name, input }), label);
        } else if (existing.should_match !== test.shouldMatch || (existing.description ?? null) !== test.description) {
          assertWriteOk(await cfQueries.updateTest({ ...base, formatName: name, current: existing, input }), label);
        }
      }
      return;
    }
    case 'quality_profile': {
      const portable = planned.data as PortableQualityProfile;
      let cache = requireCache(databaseId);
      const current = await qpQueries.general(cache, await rowIdByName(cache, 'quality_profile', name));
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await qpQueries.updateGeneral({
          ...base,
          cache,
          current,
          input: {
            name,
            description: portable.description ?? '',
            tags: portable.tags,
            language: portable.language,
          },
        }),
        label
      );

      cache = requireCache(databaseId);
      assertWriteOk(
        await qpQueries.updateQualities({
          ...base,
          cache,
          profileName: name,
          input: { orderedItems: portable.orderedItems },
        }),
        label
      );

      cache = requireCache(databaseId);
      assertWriteOk(
        await qpQueries.updateScoring({
          ...base,
          cache,
          profileName: name,
          input: {
            minimumScore: portable.minimumScore,
            upgradeUntilScore: portable.upgradeUntilScore,
            upgradeScoreIncrement: portable.upgradeScoreIncrement,
            customFormatScores: portable.customFormatScores,
          },
        }),
        label
      );
      return;
    }
    case 'radarr_naming': {
      const portable = planned.data as PortableRadarrNaming;
      const cache = requireCache(databaseId);
      const current = await namingQueries.getRadarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await namingQueries.updateRadarrNaming({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'sonarr_naming': {
      const portable = planned.data as PortableSonarrNaming;
      const cache = requireCache(databaseId);
      const current = await namingQueries.getSonarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await namingQueries.updateSonarrNaming({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'lidarr_naming': {
      const portable = planned.data as PortableLidarrNaming;
      const cache = requireCache(databaseId);
      const current = await namingQueries.getLidarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await namingQueries.updateLidarrNaming({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'radarr_media_settings': {
      const portable = planned.data as PortableMediaSettings;
      const cache = requireCache(databaseId);
      const current = await mediaSettingsQueries.getRadarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await mediaSettingsQueries.updateRadarrMediaSettings({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'sonarr_media_settings': {
      const portable = planned.data as PortableMediaSettings;
      const cache = requireCache(databaseId);
      const current = await mediaSettingsQueries.getSonarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await mediaSettingsQueries.updateSonarrMediaSettings({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'lidarr_media_settings': {
      const portable = planned.data as PortableMediaSettings;
      const cache = requireCache(databaseId);
      const current = await mediaSettingsQueries.getLidarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await mediaSettingsQueries.updateLidarrMediaSettings({ ...base, cache, current, input: { ...portable, name } }),
        label
      );
      return;
    }
    case 'radarr_quality_definitions': {
      const portable = planned.data as PortableQualityDefinitions;
      const cache = requireCache(databaseId);
      const current = await qualityDefinitionQueries.getRadarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await qualityDefinitionQueries.updateRadarrQualityDefinitions({
          ...base,
          cache,
          current,
          input: { name, entries: portable.entries },
        }),
        label
      );
      return;
    }
    case 'sonarr_quality_definitions': {
      const portable = planned.data as PortableQualityDefinitions;
      const cache = requireCache(databaseId);
      const current = await qualityDefinitionQueries.getSonarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await qualityDefinitionQueries.updateSonarrQualityDefinitions({
          ...base,
          cache,
          current,
          input: { name, entries: portable.entries },
        }),
        label
      );
      return;
    }
    case 'lidarr_quality_definitions': {
      const portable = planned.data as PortableQualityDefinitions;
      const cache = requireCache(databaseId);
      const current = await qualityDefinitionQueries.getLidarrByName(cache, name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await qualityDefinitionQueries.updateLidarrQualityDefinitions({
          ...base,
          cache,
          current,
          input: { name, entries: portable.entries },
        }),
        label
      );
      return;
    }
    case 'lidarr_metadata_profile': {
      const portable = planned.data as PortableLidarrMetadataProfile;
      const cache = requireCache(databaseId);
      const current = (await metadataProfileQueries.list(cache)).find((profile) => profile.name === name);
      if (!current) throw new Error(`${label}: not found`);
      assertWriteOk(
        await metadataProfileQueries.update({
          ...base,
          cache,
          current,
          input: {
            name,
            description: portable.description,
            primaryAlbumTypes: normalizeLidarrMetadataProfileTypeRows('primary', portable.primaryTypes),
            secondaryAlbumTypes: normalizeLidarrMetadataProfileTypeRows('secondary', portable.secondaryTypes),
            releaseStatuses: normalizeLidarrMetadataProfileReleaseStatusRows(portable.releaseStatuses),
          },
        }),
        label
      );
      return;
    }
    default: {
      const exhaustive: never = planned.entityType;
      throw new Error(`Unsupported entity type: ${exhaustive}`);
    }
  }
}

/** Type guard for a `{ success: false }` write result; narrows so `error` reads are checked. */
export function isFailedWriteResult(result: unknown): result is { success: false; error?: string } {
  return !!result && typeof result === 'object' && 'success' in result && result.success === false;
}
