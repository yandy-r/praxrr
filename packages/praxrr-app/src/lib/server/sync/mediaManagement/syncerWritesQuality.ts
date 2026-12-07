/**
 * Media management write layer: PCD quality definitions plus TRaSH naming and quality
 * definitions writes.
 */

import { trashGuideEntityCacheQueries } from '#db/queries/trashGuideEntityCache.ts';
import { trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import { toPortableNaming } from '#lib/server/trashguide/transformers/mediaManagement.ts';
import { toPortableQualityDefinitions } from '#lib/server/trashguide/transformers/qualityProfiles.ts';
import type {
  TrashGuideNamingEntity,
  TrashGuideQualitySizeEntity,
  TrashGuideSupportedArrType,
} from '#lib/server/trashguide/types.ts';
import { getCache } from '#pcd/index.ts';
import { isKnownQualityApiName } from '#pcd/entities/mediaManagement/quality-definitions/read.ts';
import { colonReplacementToDb, multiEpisodeStyleToDb } from '#shared/pcd/mediaManagement.ts';
import type { RadarrNamingConfig, SonarrNamingConfig } from '#arr/types.ts';
import { logger } from '#logger/logger.ts';
import {
  LIDARR_QUALITY_SKIP_REASON,
  type MediaSubsectionResult,
  subOk,
  subSkip,
  subFail,
  subNoop,
  readConfigId,
} from './syncerTypes.ts';
import { MediaManagementPcdWriteSyncer } from './syncerWritesPcd.ts';

export abstract class MediaManagementQualityWriteSyncer extends MediaManagementPcdWriteSyncer {
  protected async syncQualityDefinitions(databaseId: number, configName: string): Promise<MediaSubsectionResult> {
    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId },
      });
      // Source data unavailable (no Arr write attempted) → skipped, consistent across sections.
      return subSkip(`PCD cache not available for database ${databaseId}.`);
    }

    const qualityDefinitionsSource = this.resolveQualityDefinitionsSource();
    if (!qualityDefinitionsSource) {
      await logger.warn(`Unsupported instance type for quality definitions sync: ${this.instanceType}`, {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId },
      });
      return subFail('Quality definitions are not supported for this arr instance type.');
    }

    const qualityDefinitionsEntity = qualityDefinitionsSource.entityType;
    const getByName = qualityDefinitionsSource.getByName;
    const qualityDefsConfig = await getByName(cache, configName);

    if (!qualityDefsConfig) {
      await logger.debug(`Quality definitions config "${configName}" not found in ${qualityDefinitionsEntity}`, {
        source: 'Sync:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          entityType: qualityDefinitionsEntity,
        },
      });
      return subSkip(`Quality definitions config "${configName}" not found in its source database.`);
    }

    if (qualityDefsConfig.entries.length === 0) {
      await logger.debug(`Quality definitions config "${configName}" has no entries`, {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId, configName },
      });
      return subSkip(`Quality definitions config "${configName}" has no entries.`);
    }

    // Get quality API mappings from PCD (maps quality_name -> api_name)
    const apiMappings = await this.getQualityApiMappings(cache);
    if (this.instanceType === 'lidarr' && apiMappings.size === 0) {
      await logger.warn('Skipping Lidarr quality definitions sync due missing mappings', {
        source: 'Sync:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          reason: LIDARR_QUALITY_SKIP_REASON,
        },
      });
      return subSkip(LIDARR_QUALITY_SKIP_REASON);
    }

    // GET existing quality definitions from ARR
    const arrDefinitions = await this.client.getQualityDefinitions();

    // Build map of ARR quality name (lowercase) -> definition
    const arrDefMap = new Map<string, (typeof arrDefinitions)[0]>();
    for (const def of arrDefinitions) {
      if (def.quality.name) {
        arrDefMap.set(def.quality.name.toLowerCase(), def);
      }
    }

    // Update ARR definitions with PCD values
    let updatedCount = 0;
    const missingMappingEntries: string[] = [];
    const missingDefinitionEntries: string[] = [];
    for (const entry of qualityDefsConfig.entries) {
      // Get the API name for this quality
      const apiName = apiMappings.get(entry.quality_name.toLowerCase());
      if (!apiName) {
        missingMappingEntries.push(entry.quality_name);
        if (this.instanceType !== 'lidarr') {
          await logger.debug(`No API mapping found for quality "${entry.quality_name}"`, {
            source: 'Sync:QualityDefinitions',
            meta: {
              instanceId: this.instanceId,
              qualityName: entry.quality_name,
            },
          });
        }
        continue;
      }

      // Find matching ARR definition
      const arrDef = arrDefMap.get(apiName.toLowerCase());
      if (!arrDef) {
        missingDefinitionEntries.push(entry.quality_name);
        if (this.instanceType !== 'lidarr') {
          await logger.debug(`No ARR definition found for quality "${apiName}"`, {
            source: 'Sync:QualityDefinitions',
            meta: { instanceId: this.instanceId, apiName },
          });
        }
        continue;
      }

      if (this.instanceType === 'lidarr' && !isKnownQualityApiName('lidarr', apiName)) {
        missingMappingEntries.push(entry.quality_name);
        continue;
      }

      // Update the definition
      // PCD stores 0 for "unlimited", arr API expects null
      arrDef.minSize = entry.min_size;
      arrDef.maxSize = entry.max_size === 0 ? null : entry.max_size;
      arrDef.preferredSize = entry.preferred_size === 0 ? null : entry.preferred_size;
      updatedCount++;
    }

    missingMappingEntries.sort();
    missingDefinitionEntries.sort();
    if (this.instanceType === 'lidarr' && (missingMappingEntries.length > 0 || missingDefinitionEntries.length > 0)) {
      await logger.warn('Skipped unsupported Lidarr quality definitions entries', {
        source: 'Sync:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          missingMappings: missingMappingEntries,
          missingArrDefinitions: missingDefinitionEntries,
          reason: LIDARR_QUALITY_SKIP_REASON,
        },
      });
    }

    if (updatedCount === 0) {
      await logger.debug('No quality definitions matched for update', {
        source: 'Sync:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          configName,
          missingMappings: missingMappingEntries,
          missingArrDefinitions: missingDefinitionEntries,
        },
      });
      return subSkip('No quality definitions matched between the source config and this instance.');
    }

    await logger.debug(`Updating ${updatedCount} quality definitions`, {
      source: 'Sync:QualityDefinitions',
      meta: {
        instanceId: this.instanceId,
        configName,
        updatedCount,
        missingMappings: missingMappingEntries,
        missingArrDefinitions: missingDefinitionEntries,
      },
    });

    // PUT the full array back (bulk write → one subsection outcome, no per-quality remote id)
    await this.client.updateQualityDefinitions(arrDefinitions);
    return subOk(null);
  }

  protected async syncTrashNaming(
    selection: { sourceId: number; itemName: string } | null
  ): Promise<MediaSubsectionResult> {
    if (!selection) return subNoop();

    const source = trashGuideSourcesQueries.getById(selection.sourceId);
    if (!source) {
      await logger.warn(`TRaSH source ${selection.sourceId} not found for naming sync`, {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId, sourceId: selection.sourceId },
      });
      return subFail(`TRaSH source ${selection.sourceId} is no longer available.`);
    }
    if (source.arr_type !== this.instanceType) {
      return subSkip('TRaSH naming source does not match this explicit arr target.');
    }

    const cachedEntities = trashGuideEntityCacheQueries.getBySourceAndType(selection.sourceId, 'naming');
    const cached = cachedEntities.find((e) => e.name === selection.itemName);
    if (!cached) {
      await logger.warn(`TRaSH naming entity "${selection.itemName}" not found in cache`, {
        source: 'Sync:Naming',
        meta: {
          instanceId: this.instanceId,
          sourceId: selection.sourceId,
          itemName: selection.itemName,
        },
      });
      return subFail('TRaSH naming entity is not in the local cache.');
    }

    const entity = JSON.parse(cached.jsonData) as TrashGuideNamingEntity;
    const arrType = source.arr_type as TrashGuideSupportedArrType;
    const result = toPortableNaming(entity, arrType);

    if (result.portableEntityType === 'radarr_naming') {
      const portable = result.data;
      const existingConfig = (await this.client.getNamingConfig()) as RadarrNamingConfig;
      const updatedConfig: RadarrNamingConfig = {
        ...existingConfig,
        renameMovies: portable.rename,
        replaceIllegalCharacters: portable.replaceIllegalCharacters,
        colonReplacementFormat: portable.colonReplacementFormat,
        standardMovieFormat: portable.movieFormat,
        movieFolderFormat: portable.movieFolderFormat,
      };

      await logger.debug('Updating Radarr naming from TRaSH', {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId, trashEntity: entity.name },
      });

      await this.client.updateNamingConfig(updatedConfig);
      return subOk(readConfigId(existingConfig));
    }

    if (result.portableEntityType === 'sonarr_naming') {
      const portable = result.data;
      const existingConfig = (await this.client.getNamingConfig()) as SonarrNamingConfig;
      const updatedConfig: SonarrNamingConfig = {
        ...existingConfig,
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

      await logger.debug('Updating Sonarr naming from TRaSH', {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId, trashEntity: entity.name },
      });

      await this.client.updateNamingConfig(updatedConfig);
      return subOk(readConfigId(existingConfig));
    }

    return subSkip('TRaSH naming is not supported for this arr instance type.');
  }

  protected async syncTrashQualityDefinitions(
    selection: { sourceId: number; itemName: string } | null
  ): Promise<MediaSubsectionResult> {
    if (!selection) return subNoop();

    const source = trashGuideSourcesQueries.getById(selection.sourceId);
    if (!source) {
      await logger.warn(`TRaSH source ${selection.sourceId} not found for quality definitions sync`, {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId, sourceId: selection.sourceId },
      });
      return subFail(`TRaSH source ${selection.sourceId} is no longer available.`);
    }
    if (source.arr_type !== this.instanceType) {
      return subSkip('TRaSH quality-definition source does not match this explicit arr target.');
    }

    const cachedEntities = trashGuideEntityCacheQueries.getBySourceAndType(selection.sourceId, 'quality_size');
    const cached = cachedEntities.find((e) => e.name === selection.itemName);
    if (!cached) {
      await logger.warn(`TRaSH quality_size entity "${selection.itemName}" not found in cache`, {
        source: 'Sync:QualityDefinitions',
        meta: {
          instanceId: this.instanceId,
          sourceId: selection.sourceId,
          itemName: selection.itemName,
        },
      });
      return subFail('TRaSH quality definition is not in the local cache.');
    }

    const entity = JSON.parse(cached.jsonData) as TrashGuideQualitySizeEntity;
    const arrType = source.arr_type as TrashGuideSupportedArrType;
    const result = toPortableQualityDefinitions(entity, arrType);

    if (result.data.entries.length === 0) {
      await logger.debug(`TRaSH quality definitions "${entity.name}" has no entries`, {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId, entityName: entity.name },
      });
      return subSkip(`TRaSH quality definition "${entity.name}" has no entries.`);
    }

    // GET existing quality definitions from Arr
    const arrDefinitions = await this.client.getQualityDefinitions();
    const arrDefMap = new Map<string, (typeof arrDefinitions)[0]>();
    for (const def of arrDefinitions) {
      if (def.quality.name) {
        arrDefMap.set(def.quality.name.toLowerCase(), def);
      }
    }

    // TRaSH transformer already resolves quality names to canonical API names
    let updatedCount = 0;
    for (const entry of result.data.entries) {
      const arrDef = arrDefMap.get(entry.quality_name.toLowerCase());
      if (!arrDef) {
        await logger.debug(`No Arr definition found for TRaSH quality "${entry.quality_name}"`, {
          source: 'Sync:QualityDefinitions',
          meta: {
            instanceId: this.instanceId,
            qualityName: entry.quality_name,
          },
        });
        continue;
      }

      arrDef.minSize = entry.min_size;
      arrDef.maxSize = entry.max_size === 0 ? null : entry.max_size;
      arrDef.preferredSize = entry.preferred_size === 0 ? null : entry.preferred_size;
      updatedCount++;
    }

    if (updatedCount === 0) {
      await logger.debug('No TRaSH quality definitions matched for update', {
        source: 'Sync:QualityDefinitions',
        meta: { instanceId: this.instanceId, entityName: entity.name },
      });
      return subSkip('No TRaSH quality definitions matched the definitions on this instance.');
    }

    await logger.debug(`Updating ${updatedCount} quality definitions from TRaSH`, {
      source: 'Sync:QualityDefinitions',
      meta: {
        instanceId: this.instanceId,
        entityName: entity.name,
        updatedCount,
      },
    });

    await this.client.updateQualityDefinitions(arrDefinitions);
    return subOk(null);
  }
}
