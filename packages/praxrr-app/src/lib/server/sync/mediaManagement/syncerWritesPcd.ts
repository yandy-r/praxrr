/**
 * Media management write layer: prepared (reviewed) writes plus PCD media settings and
 * naming writes.
 */

import { getCache, type PCDCache } from '$pcd/index.ts';
import {
  getLidarrByName as getLidarrNaming,
  getRadarrByName as getRadarrNaming,
  getSonarrByName as getSonarrNaming,
} from '$pcd/entities/mediaManagement/naming/read.ts';
import type { LidarrMediaSettingsRow, RadarrMediaSettingsRow, SonarrMediaSettingsRow } from '$shared/pcd/display.ts';
import { colonReplacementToDb, multiEpisodeStyleToDb } from '$shared/pcd/mediaManagement.ts';
import type {
  ArrMediaManagementConfig,
  ArrNamingConfig,
  ArrQualityDefinition,
  RadarrNamingConfig,
  SonarrNamingConfig,
} from '$arr/types.ts';
import { logger } from '$logger/logger.ts';
import {
  LIDARR_UNSUPPORTED_FIELD_REASON,
  LIDARR_NAMING_SOURCE_FIELD_REASON,
  type MediaSubsectionResult,
  subOk,
  subSkip,
  subFail,
  readConfigId,
  type PreparedMediaManagementWrite,
  type PreparedQualityDefinitionsWrite,
  LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS,
} from './syncerTypes.ts';
import { MediaManagementQualityPreviewSyncer } from './syncerPreviewQuality.ts';

export abstract class MediaManagementPcdWriteSyncer extends MediaManagementQualityPreviewSyncer {
  protected async syncPreparedSingleton(
    subsection: 'mediaSettings' | 'naming',
    prepared: Readonly<PreparedMediaManagementWrite>,
    currentGuard: Readonly<Record<string, unknown>> | null
  ): Promise<MediaSubsectionResult> {
    const guardRemoteId = readConfigId(currentGuard);
    const payloadRemoteId = readConfigId(prepared.payload);
    if (guardRemoteId !== prepared.remoteId || payloadRemoteId !== prepared.remoteId) {
      return subFail('Prepared media-management identity guard is inconsistent.');
    }

    const payload = structuredClone(prepared.payload);
    if (subsection === 'mediaSettings') {
      await this.client.updateMediaManagementConfig(payload as unknown as ArrMediaManagementConfig);
    } else {
      await this.client.updateNamingConfig(payload as unknown as ArrNamingConfig);
    }
    return subOk(prepared.remoteId);
  }

  protected async syncPreparedQualityDefinitions(
    prepared: Readonly<PreparedQualityDefinitionsWrite>,
    currentGuards: readonly ArrQualityDefinition[]
  ): Promise<MediaSubsectionResult> {
    const guardIds = currentGuards.map((definition) => definition.id);
    const payloadIds = prepared.payload.map((definition) => definition.id);
    if (JSON.stringify(guardIds) !== JSON.stringify(payloadIds)) {
      return subFail('Prepared quality-definition identity guards are inconsistent.');
    }

    await this.client.updateQualityDefinitions([...structuredClone(prepared.payload)]);
    return subOk(null);
  }

  protected async syncMediaSettings(databaseId: number, configName: string): Promise<MediaSubsectionResult> {
    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Sync:MediaSettings',
        meta: { instanceId: this.instanceId },
      });
      // Source data unavailable (no Arr write attempted) → skipped, consistent across sections.
      return subSkip(`PCD cache not available for database ${databaseId}.`);
    }

    const mediaSettingsSource = this.resolveMediaSettingsSource();
    if (!mediaSettingsSource) {
      await logger.warn(`Unsupported instance type for media settings sync: ${this.instanceType}`, {
        source: 'Sync:MediaSettings',
        meta: { instanceId: this.instanceId },
      });
      return subFail('Media settings are not supported for this arr instance type.');
    }

    const mediaSettingsEntity = mediaSettingsSource.entityType;

    // Fetch from PCD by config name
    let mediaSettings: RadarrMediaSettingsRow | SonarrMediaSettingsRow | LidarrMediaSettingsRow | null = null;
    mediaSettings = await mediaSettingsSource.getByName(cache, configName);

    if (!mediaSettings) {
      await logger.debug(`Media settings config "${configName}" not found in ${mediaSettingsEntity}`, {
        source: 'Sync:MediaSettings',
        meta: {
          instanceId: this.instanceId,
          configName,
          entityType: mediaSettingsEntity,
        },
      });
      return subSkip(`Media settings config "${configName}" not found in its source database.`);
    }

    // GET existing config
    const existingConfig = await this.client.getMediaManagementConfig();
    const managedUpdates = {
      downloadPropersAndRepacks: this.mapPropersRepacks(mediaSettings.propers_repacks),
      enableMediaInfo: mediaSettings.enable_media_info,
    };

    let updatedConfig = {
      ...existingConfig,
      ...managedUpdates,
    };
    let appliedFields = Object.keys(managedUpdates);

    if (this.instanceType === 'lidarr') {
      const applied = this.applyConfigUpdates(existingConfig, managedUpdates);
      updatedConfig = applied.updatedConfig;
      appliedFields = applied.appliedFields;

      if (applied.missingFields.length > 0) {
        await logger.warn('Skipping unsupported Lidarr media settings fields', {
          source: 'Sync:MediaSettings',
          meta: {
            instanceId: this.instanceId,
            configName,
            missingFields: applied.missingFields,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
          },
        });
      }

      if (appliedFields.length === 0) {
        await logger.warn('No supported Lidarr media settings fields available to sync', {
          source: 'Sync:MediaSettings',
          meta: {
            instanceId: this.instanceId,
            configName,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
          },
        });
        return subSkip(LIDARR_UNSUPPORTED_FIELD_REASON);
      }

      const unchangedFields = this.getUnmanagedConfigFields(existingConfig, [
        'downloadPropersAndRepacks',
        'enableMediaInfo',
      ]);
      if (unchangedFields.length > 0) {
        await logger.debug('Leaving unsupported Lidarr media settings fields unchanged', {
          source: 'Sync:MediaSettings',
          meta: {
            instanceId: this.instanceId,
            configName,
            unchangedFields,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
          },
        });
      }
    }

    await logger.debug('Updating media settings', {
      source: 'Sync:MediaSettings',
      meta: {
        instanceId: this.instanceId,
        configName,
        propersRepacks: managedUpdates.downloadPropersAndRepacks,
        enableMediaInfo: managedUpdates.enableMediaInfo,
        appliedFields,
      },
    });

    await this.client.updateMediaManagementConfig(updatedConfig);
    return subOk(readConfigId(existingConfig));
  }

  protected async syncNaming(databaseId: number, configName: string): Promise<MediaSubsectionResult> {
    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId },
      });
      // Source data unavailable (no Arr write attempted) → skipped, consistent across sections.
      return subSkip(`PCD cache not available for database ${databaseId}.`);
    }

    if (this.instanceType === 'radarr') {
      return this.syncRadarrNaming(cache, configName);
    } else if (this.instanceType === 'sonarr') {
      return this.syncSonarrNaming(cache, configName);
    } else if (this.instanceType === 'lidarr') {
      return this.syncLidarrNaming(cache, configName);
    }

    await logger.warn(`Unsupported instance type for naming sync: ${this.instanceType}`, {
      source: 'Sync:Naming',
      meta: { instanceId: this.instanceId },
    });
    return subFail('Naming is not supported for this arr instance type.');
  }

  protected async syncRadarrNaming(cache: PCDCache, configName: string): Promise<MediaSubsectionResult> {
    const naming = await getRadarrNaming(cache, configName);
    if (!naming) {
      await logger.debug(`Radarr naming config "${configName}" not found in PCD`, {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId, configName },
      });
      return subSkip(`Radarr naming config "${configName}" not found in its source database.`);
    }

    // GET existing config
    const existingConfig = (await this.client.getNamingConfig()) as RadarrNamingConfig;

    // Transform and update
    const updatedConfig: RadarrNamingConfig = {
      ...existingConfig,
      renameMovies: naming.rename,
      replaceIllegalCharacters: naming.replace_illegal_characters,
      colonReplacementFormat: naming.colon_replacement_format,
      standardMovieFormat: naming.movie_format,
      movieFolderFormat: naming.movie_folder_format,
    };

    await logger.debug('Updating Radarr naming', {
      source: 'Sync:Naming',
      meta: {
        instanceId: this.instanceId,
        configName,
        renameMovies: updatedConfig.renameMovies,
        colonReplacementFormat: updatedConfig.colonReplacementFormat,
      },
    });

    await this.client.updateNamingConfig(updatedConfig);
    return subOk(readConfigId(existingConfig));
  }

  protected async syncLidarrNaming(cache: PCDCache, configName: string): Promise<MediaSubsectionResult> {
    const naming = await getLidarrNaming(cache, configName);
    if (!naming) {
      await logger.debug(`Lidarr naming config "${configName}" not found in lidarr_naming`, {
        source: 'Sync:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          entityType: 'lidarr_naming',
        },
      });
      return subSkip(`Lidarr naming config "${configName}" not found in its source database.`);
    }

    const existingConfig = await this.client.getNamingConfig();
    const lidarrUpdates = {
      renameTracks: naming.rename,
      standardTrackFormat: naming.standard_track_format,
      multiDiscTrackFormat: naming.multi_disc_track_format,
      artistFolderFormat: naming.artist_folder_format,
      replaceIllegalCharacters: naming.replace_illegal_characters,
      colonReplacementFormat: colonReplacementToDb(naming.colon_replacement_format),
    };
    const { updatedConfig, appliedFields, missingFields } = this.applyConfigUpdates(existingConfig, lidarrUpdates);

    if (missingFields.length > 0) {
      await logger.warn('Skipping unsupported Lidarr naming target fields', {
        source: 'Sync:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          missingFields,
          reason: LIDARR_UNSUPPORTED_FIELD_REASON,
        },
      });
    }

    await logger.debug('Skipping unsupported Lidarr naming source fields', {
      source: 'Sync:Naming',
      meta: {
        instanceId: this.instanceId,
        configName,
        skippedFields: [...LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS],
        reason: LIDARR_NAMING_SOURCE_FIELD_REASON,
      },
    });

    if (appliedFields.length === 0) {
      await logger.warn('No supported Lidarr naming fields available to sync', {
        source: 'Sync:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          reason: LIDARR_UNSUPPORTED_FIELD_REASON,
        },
      });
      return subSkip(LIDARR_UNSUPPORTED_FIELD_REASON);
    }

    const unchangedFields = this.getUnmanagedConfigFields(existingConfig, [
      'renameTracks',
      'standardTrackFormat',
      'multiDiscTrackFormat',
      'artistFolderFormat',
      'replaceIllegalCharacters',
      'colonReplacementFormat',
    ]);
    if (unchangedFields.length > 0) {
      await logger.debug('Leaving unsupported Lidarr naming fields unchanged', {
        source: 'Sync:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          unchangedFields,
          reason: LIDARR_UNSUPPORTED_FIELD_REASON,
        },
      });
    }

    await logger.debug('Updating Lidarr naming', {
      source: 'Sync:Naming',
      meta: {
        instanceId: this.instanceId,
        configName,
        appliedFields,
      },
    });

    await this.client.updateNamingConfig(updatedConfig);
    return subOk(readConfigId(existingConfig));
  }

  protected async syncSonarrNaming(cache: PCDCache, configName: string): Promise<MediaSubsectionResult> {
    const naming = await getSonarrNaming(cache, configName);
    if (!naming) {
      await logger.debug(`Sonarr naming config "${configName}" not found in PCD`, {
        source: 'Sync:Naming',
        meta: { instanceId: this.instanceId, configName },
      });
      return subSkip(`Sonarr naming config "${configName}" not found in its source database.`);
    }

    // GET existing config
    const existingConfig = (await this.client.getNamingConfig()) as SonarrNamingConfig;

    // Transform and update - Sonarr uses integers for enums
    const updatedConfig: SonarrNamingConfig = {
      ...existingConfig,
      renameEpisodes: naming.rename,
      replaceIllegalCharacters: naming.replace_illegal_characters,
      colonReplacementFormat: colonReplacementToDb(naming.colon_replacement_format),
      customColonReplacementFormat: naming.custom_colon_replacement_format,
      multiEpisodeStyle: multiEpisodeStyleToDb(naming.multi_episode_style),
      standardEpisodeFormat: naming.standard_episode_format,
      dailyEpisodeFormat: naming.daily_episode_format,
      animeEpisodeFormat: naming.anime_episode_format,
      seriesFolderFormat: naming.series_folder_format,
      seasonFolderFormat: naming.season_folder_format,
    };

    await logger.debug('Updating Sonarr naming', {
      source: 'Sync:Naming',
      meta: {
        instanceId: this.instanceId,
        configName,
        renameEpisodes: updatedConfig.renameEpisodes,
        colonReplacementFormat: updatedConfig.colonReplacementFormat,
        multiEpisodeStyle: updatedConfig.multiEpisodeStyle,
      },
    });

    await this.client.updateNamingConfig(updatedConfig);
    return subOk(readConfigId(existingConfig));
  }
}
