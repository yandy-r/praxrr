/**
 * Media management preview layer: PCD quality definitions plus TRaSH naming and
 * quality definitions previews.
 */

import { trashGuideEntityCacheQueries } from '#db/queries/trashGuideEntityCache.ts';
import { trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import { toPortableNaming } from '#lib/server/trashguide/transformers/mediaManagement.ts';
import { toPortableQualityDefinitions } from '#lib/server/trashguide/transformers/qualityProfiles.ts';
import type { TrashGuideNamingEntity, TrashGuideQualitySizeEntity } from '#lib/server/trashguide/types.ts';
import { getCache } from '#pcd/index.ts';
import { isKnownQualityApiName } from '#pcd/entities/mediaManagement/quality-definitions/read.ts';
import { colonReplacementToDb, multiEpisodeStyleToDb } from '#shared/pcd/mediaManagement.ts';
import type { ArrQualityDefinition } from '#arr/types.ts';
import { logger } from '#logger/logger.ts';
import { diffSingletonEntity } from '../preview/sectionDiffs.ts';
import type { EntityChange } from '../preview/types.ts';
import type { SyncArrType } from '../mappings.ts';
import { LIDARR_QUALITY_SKIP_REASON, readConfigId, type MediaManagementReviewAccumulator } from './syncerTypes.ts';
import { MediaManagementPcdPreviewSyncer } from './syncerPreviewPcd.ts';

export abstract class MediaManagementQualityPreviewSyncer extends MediaManagementPcdPreviewSyncer {
  protected async generateQualityDefinitionsPreview(
    databaseId: number | null,
    configName: string | null,
    instanceType: SyncArrType,
    review: MediaManagementReviewAccumulator
  ): Promise<readonly EntityChange[]> {
    this.assertMediaManagementSubsectionSupported('qualityDefinitions', instanceType);

    if (!databaseId || !configName) {
      await logger.warn('Quality definitions preview skipped because it is not configured', {
        source: 'Preview:MediaManagement',
        meta: {
          instanceId: this.instanceId,
          subsection: 'qualityDefinitions',
          code: 'missing_optional_config',
        },
      });
      return [];
    }

    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Preview:QualityDefinitions',
        meta: { instanceId: this.instanceId },
      });
      return [];
    }

    const qualityDefinitionsSource = this.resolveQualityDefinitionsSource();
    if (!qualityDefinitionsSource) {
      await logger.warn(`Unsupported instance type for quality definitions preview: ${this.instanceType}`, {
        source: 'Preview:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          subsection: 'qualityDefinitions',
        },
      });
      return [];
    }

    const qualityDefsConfig = await qualityDefinitionsSource.getByName(cache, configName);
    if (!qualityDefsConfig) {
      await logger.debug(
        `Quality definitions config "${configName}" not found in ${qualityDefinitionsSource.entityType}`,
        {
          source: 'Preview:QualityDefinitions',
          meta: {
            instanceId: this.instanceId,
            configName,
            subsection: 'qualityDefinitions',
          },
        }
      );
      return [];
    }

    review.pcd.qualityDefinitionsSource = {
      sourceKind: 'pcd',
      databaseId,
      entityType: qualityDefinitionsSource.entityType,
      configName,
      config: qualityDefsConfig,
    };
    review.selections.qualityDefinitions = {
      sourceKind: 'pcd',
      databaseId,
      entityType: qualityDefinitionsSource.entityType,
      configName,
    };

    if (qualityDefsConfig.entries.length === 0) {
      await logger.debug(`Quality definitions config "${configName}" has no entries`, {
        source: 'Preview:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          subsection: 'qualityDefinitions',
        },
      });
      return [];
    }

    const apiMappings = await this.getQualityApiMappings(cache);
    review.pcd.qualityApiMappings = [...apiMappings.entries()].sort(([left], [right]) => left.localeCompare(right));
    if (instanceType === 'lidarr' && apiMappings.size === 0) {
      await logger.warn('Skipping Lidarr quality definitions preview due missing mappings', {
        source: 'Preview:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          subsection: 'qualityDefinitions',
          reason: LIDARR_QUALITY_SKIP_REASON,
        },
      });
      return [];
    }

    const arrDefinitions = await this.client.getQualityDefinitions();
    const desiredDefinitions = structuredClone(arrDefinitions);
    const arrDefMap = new Map<string, ArrQualityDefinition>();
    const desiredDefMap = new Map<string, ArrQualityDefinition>();
    for (let index = 0; index < arrDefinitions.length; index += 1) {
      const def = arrDefinitions[index];
      if (typeof def.quality?.name === 'string') {
        arrDefMap.set(def.quality.name.toLowerCase(), def);
        desiredDefMap.set(def.quality.name.toLowerCase(), desiredDefinitions[index]);
      }
    }

    const changes: EntityChange[] = [];
    const missingMappingEntries: string[] = [];
    const missingDefinitionEntries: string[] = [];
    const matchedRemoteIds: number[] = [];

    for (const entry of qualityDefsConfig.entries) {
      const apiName = apiMappings.get(entry.quality_name.toLowerCase());
      if (!apiName) {
        missingMappingEntries.push(entry.quality_name);
        continue;
      }

      if (instanceType === 'lidarr' && !isKnownQualityApiName('lidarr', apiName)) {
        missingMappingEntries.push(entry.quality_name);
        continue;
      }

      const arrDefinition = arrDefMap.get(apiName.toLowerCase());
      if (!arrDefinition) {
        missingDefinitionEntries.push(entry.quality_name);
        continue;
      }

      const desiredDefinitionTarget = desiredDefMap.get(apiName.toLowerCase());
      if (!desiredDefinitionTarget) {
        missingDefinitionEntries.push(entry.quality_name);
        continue;
      }

      const desiredDefinition = {
        ...arrDefinition,
        minSize: entry.min_size,
        maxSize: entry.max_size === 0 ? null : entry.max_size,
        preferredSize: entry.preferred_size === 0 ? null : entry.preferred_size,
      };
      desiredDefinitionTarget.minSize = desiredDefinition.minSize;
      desiredDefinitionTarget.maxSize = desiredDefinition.maxSize;
      desiredDefinitionTarget.preferredSize = desiredDefinition.preferredSize;
      matchedRemoteIds.push(arrDefinition.id);

      const change = diffSingletonEntity({
        entityType: 'qualityDefinition',
        name: entry.quality_name,
        desiredEntity: desiredDefinition as ArrQualityDefinition & Record<string, unknown>,
        currentEntity: arrDefinition as ArrQualityDefinition & Record<string, unknown>,
        currentComparable: (def) => ({
          minSize: def.minSize,
          maxSize: def.maxSize,
          preferredSize: def.preferredSize,
        }),
        desiredComparable: (def) => ({
          minSize: def.minSize,
          maxSize: def.maxSize,
          preferredSize: def.preferredSize,
        }),
        currentRemoteId: (def) => (def as ArrQualityDefinition).id,
      });

      if (change.action !== 'unchanged') {
        changes.push(change);
      }
    }

    review.arr.qualityDefinitionsCurrent = arrDefinitions;
    review.capabilities.qualityDefinitions = {
      definitions: arrDefinitions.map((definition) => ({
        id: definition.id,
        name: definition.quality?.name ?? null,
      })),
      matchedRemoteIds,
      missingMappings: [...missingMappingEntries].sort(),
      missingArrDefinitions: [...missingDefinitionEntries].sort(),
    };
    if (matchedRemoteIds.length > 0) {
      review.desired.qualityDefinitions = {
        name: configName,
        sourceKind: 'pcd',
        payload: desiredDefinitions,
        matchedRemoteIds,
      };
    }

    if (instanceType === 'lidarr' && (missingMappingEntries.length > 0 || missingDefinitionEntries.length > 0)) {
      await logger.warn('Skipped unsupported Lidarr quality definitions entries', {
        source: 'Preview:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          missingMappings: missingMappingEntries,
          missingArrDefinitions: missingDefinitionEntries,
          reason: LIDARR_QUALITY_SKIP_REASON,
          subsection: 'qualityDefinitions',
        },
      });
    }

    if (changes.length === 0) {
      await logger.debug('No quality definition changes found for preview', {
        source: 'Preview:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          missingMappings: missingMappingEntries,
          missingArrDefinitions: missingDefinitionEntries,
          subsection: 'qualityDefinitions',
        },
      });
    }

    return changes;
  }

  protected async generateTrashNamingPreview(
    selection: { sourceId: number; itemName: string } | null,
    instanceType: SyncArrType,
    review: MediaManagementReviewAccumulator
  ): Promise<EntityChange | null> {
    if (!selection) return null;

    const source = trashGuideSourcesQueries.getById(selection.sourceId);
    const cached = trashGuideEntityCacheQueries
      .getBySourceAndType(selection.sourceId, 'naming')
      .find((entity) => entity.name === selection.itemName);
    if (!source || !cached || source.arr_type !== instanceType) {
      review.pcd.namingSource = {
        sourceKind: 'trash',
        selection,
        source: source ?? null,
        cached: cached ?? null,
      };
      review.selections.naming = { sourceKind: 'trash', ...selection };
      review.capabilities.naming = {
        supported: false,
        sourceArrType: source?.arr_type ?? null,
        targetArrType: instanceType,
      };
      return null;
    }

    const entity = JSON.parse(cached.jsonData) as TrashGuideNamingEntity;
    const transformed = toPortableNaming(entity, source.arr_type);
    const expectedEntityType = `${instanceType}_naming`;
    if (transformed.portableEntityType !== expectedEntityType) {
      throw new Error('TRaSH naming source does not match the explicit target arr type.');
    }

    const current = (await this.client.getNamingConfig()) as Record<string, unknown>;
    let updates: Record<string, unknown>;
    if (transformed.portableEntityType === 'radarr_naming') {
      const portable = transformed.data;
      updates = {
        renameMovies: portable.rename,
        replaceIllegalCharacters: portable.replaceIllegalCharacters,
        colonReplacementFormat: portable.colonReplacementFormat,
        standardMovieFormat: portable.movieFormat,
        movieFolderFormat: portable.movieFolderFormat,
      };
    } else {
      const portable = transformed.data;
      updates = {
        renameEpisodes: portable.rename,
        replaceIllegalCharacters: portable.replaceIllegalCharacters,
        colonReplacementFormat: colonReplacementToDb(portable.colonReplacementFormat),
        customColonReplacementFormat: portable.customColonReplacementFormat,
        multiEpisodeStyle: multiEpisodeStyleToDb(portable.multiEpisodeStyle),
        standardEpisodeFormat: portable.standardEpisodeFormat,
        dailyEpisodeFormat: portable.dailyEpisodeFormat,
        animeEpisodeFormat: portable.animeEpisodeFormat,
        seriesFolderFormat: portable.seriesFolderFormat,
        seasonFolderFormat: portable.seasonFolderFormat,
      };
    }
    const desired = { ...current, ...updates };

    review.pcd.namingSource = {
      sourceKind: 'trash',
      selection,
      source,
      cacheIdentity: {
        id: cached.id,
        trashId: cached.trashId,
        contentHash: cached.contentHash,
        filePath: cached.filePath,
      },
      entity,
      transformed,
    };
    review.selections.naming = {
      sourceKind: 'trash',
      ...selection,
      arrType: source.arr_type,
    };
    review.arr.namingCurrent = current;
    review.capabilities.naming = {
      supported: true,
      observedFields: Object.keys(current).sort(),
      appliedFields: Object.keys(updates).sort(),
    };
    review.desired.naming = {
      name: selection.itemName,
      sourceKind: 'trash',
      payload: desired,
      remoteId: readConfigId(current),
    };

    return diffSingletonEntity({
      entityType: 'naming',
      name: selection.itemName,
      desiredEntity: desired,
      currentEntity: current,
      currentRemoteId: (config) => (config as { id?: number | null }).id ?? null,
    });
  }

  protected async generateTrashQualityDefinitionsPreview(
    selection: { sourceId: number; itemName: string } | null,
    instanceType: SyncArrType,
    review: MediaManagementReviewAccumulator
  ): Promise<readonly EntityChange[]> {
    if (!selection) return [];

    const source = trashGuideSourcesQueries.getById(selection.sourceId);
    const cached = trashGuideEntityCacheQueries
      .getBySourceAndType(selection.sourceId, 'quality_size')
      .find((entity) => entity.name === selection.itemName);
    if (!source || !cached || source.arr_type !== instanceType) {
      review.pcd.qualityDefinitionsSource = {
        sourceKind: 'trash',
        selection,
        source: source ?? null,
        cached: cached ?? null,
      };
      review.selections.qualityDefinitions = {
        sourceKind: 'trash',
        ...selection,
      };
      review.capabilities.qualityDefinitions = {
        supported: false,
        sourceArrType: source?.arr_type ?? null,
        targetArrType: instanceType,
      };
      return [];
    }

    const entity = JSON.parse(cached.jsonData) as TrashGuideQualitySizeEntity;
    const transformed = toPortableQualityDefinitions(entity, source.arr_type);
    const current = await this.client.getQualityDefinitions();
    const desired = structuredClone(current);
    const desiredByName = new Map(
      desired.flatMap((definition) =>
        typeof definition.quality?.name === 'string'
          ? [[definition.quality.name.toLowerCase(), definition] as const]
          : []
      )
    );
    const currentByName = new Map(
      current.flatMap((definition) =>
        typeof definition.quality?.name === 'string'
          ? [[definition.quality.name.toLowerCase(), definition] as const]
          : []
      )
    );
    const changes: EntityChange[] = [];
    const matchedRemoteIds: number[] = [];
    const missingDefinitions: string[] = [];

    for (const entry of transformed.data.entries) {
      const desiredDefinition = desiredByName.get(entry.quality_name.toLowerCase());
      const currentDefinition = currentByName.get(entry.quality_name.toLowerCase());
      if (!desiredDefinition || !currentDefinition) {
        missingDefinitions.push(entry.quality_name);
        continue;
      }
      desiredDefinition.minSize = entry.min_size;
      desiredDefinition.maxSize = entry.max_size === 0 ? null : entry.max_size;
      desiredDefinition.preferredSize = entry.preferred_size === 0 ? null : entry.preferred_size;
      matchedRemoteIds.push(desiredDefinition.id);

      const change = diffSingletonEntity({
        entityType: 'qualityDefinition',
        name: entry.quality_name,
        desiredEntity: desiredDefinition as ArrQualityDefinition & Record<string, unknown>,
        currentEntity: currentDefinition as ArrQualityDefinition & Record<string, unknown>,
        currentComparable: (definition) => ({
          minSize: definition.minSize,
          maxSize: definition.maxSize,
          preferredSize: definition.preferredSize,
        }),
        desiredComparable: (definition) => ({
          minSize: definition.minSize,
          maxSize: definition.maxSize,
          preferredSize: definition.preferredSize,
        }),
        currentRemoteId: (definition) => (definition as ArrQualityDefinition).id,
      });
      if (change.action !== 'unchanged') changes.push(change);
    }

    review.pcd.qualityDefinitionsSource = {
      sourceKind: 'trash',
      selection,
      source,
      cacheIdentity: {
        id: cached.id,
        trashId: cached.trashId,
        contentHash: cached.contentHash,
        filePath: cached.filePath,
      },
      entity,
      transformed,
    };
    review.selections.qualityDefinitions = {
      sourceKind: 'trash',
      ...selection,
      arrType: source.arr_type,
    };
    review.arr.qualityDefinitionsCurrent = current;
    review.capabilities.qualityDefinitions = {
      supported: true,
      definitions: current.map((definition) => ({
        id: definition.id,
        name: definition.quality?.name ?? null,
      })),
      matchedRemoteIds,
      missingDefinitions,
    };
    if (matchedRemoteIds.length > 0) {
      review.desired.qualityDefinitions = {
        name: selection.itemName,
        sourceKind: 'trash',
        payload: desired,
        matchedRemoteIds,
      };
    }

    return changes;
  }
}
