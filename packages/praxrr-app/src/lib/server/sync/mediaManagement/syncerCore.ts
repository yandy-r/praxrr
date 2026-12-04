/**
 * Media management syncer core: instance type, source resolution and config helpers
 * shared by the preview and write layers.
 */

import { BaseSyncer } from '../base.ts';
import { arrSyncQueries } from '$db/queries/arrSync.ts';
import { trashGuideSyncQueries } from '$db/queries/trashGuideSync.ts';
import type { PCDCache } from '$pcd/index.ts';
import {
  getLidarrByName as getLidarrMediaSettings,
  getRadarrByName as getRadarrMediaSettings,
  getSonarrByName as getSonarrMediaSettings,
} from '$pcd/entities/mediaManagement/media-settings/read.ts';
import {
  getLidarrByName as getLidarrNaming,
  getRadarrByName as getRadarrNaming,
  getSonarrByName as getSonarrNaming,
} from '$pcd/entities/mediaManagement/naming/read.ts';
import {
  getLidarrByName as getLidarrQualityDefs,
  getQualityApiMappings,
  getRadarrByName as getRadarrQualityDefs,
  getSonarrByName as getSonarrQualityDefs,
} from '$pcd/entities/mediaManagement/quality-definitions/read.ts';
import type {
  LidarrMediaSettingsRow,
  LidarrNamingRow,
  QualityDefinitionsConfig,
  RadarrMediaSettingsRow,
  RadarrNamingRow,
  SonarrMediaSettingsRow,
  SonarrNamingRow,
} from '$shared/pcd/display.ts';
import { colonReplacementToDb, multiEpisodeStyleToDb } from '$shared/pcd/mediaManagement.ts';
import type { ArrPropersAndRepacks, ArrType } from '$arr/types.ts';
import {
  type MediaManagementPreviewConfig as MediaManagementSyncConfig,
  parseMediaManagementPreviewConfig,
} from '../preview/sectionConfigs.ts';
import {
  getUnsupportedMediaManagementSubsectionReason,
  type MediaManagementSubsection,
  type SyncArrType,
} from '../mappings.ts';
import type { NamingSource } from './syncerTypes.ts';

export abstract class MediaManagementSyncerCore extends BaseSyncer {
  protected instanceType: ArrType;

  constructor(
    client: ConstructorParameters<typeof BaseSyncer>[0],
    instanceId: number,
    instanceName: string,
    instanceType: ArrType
  ) {
    super(client, instanceId, instanceName);
    this.instanceType = instanceType;
  }

  protected resolveNamingSource(): NamingSource | null {
    if (this.instanceType === 'radarr') {
      return {
        getByName: getRadarrNaming,
        entityType: 'radarr_naming',
        toDesiredPayload: (naming) => {
          const radarrNaming = naming as RadarrNamingRow;
          return {
            renameMovies: radarrNaming.rename,
            replaceIllegalCharacters: radarrNaming.replace_illegal_characters,
            colonReplacementFormat: radarrNaming.colon_replacement_format,
            standardMovieFormat: radarrNaming.movie_format,
            movieFolderFormat: radarrNaming.movie_folder_format,
          };
        },
      };
    }

    if (this.instanceType === 'sonarr') {
      return {
        getByName: getSonarrNaming,
        entityType: 'sonarr_naming',
        toDesiredPayload: (naming) => {
          const sonarrNaming = naming as SonarrNamingRow;
          return {
            renameEpisodes: sonarrNaming.rename,
            replaceIllegalCharacters: sonarrNaming.replace_illegal_characters,
            colonReplacementFormat: colonReplacementToDb(sonarrNaming.colon_replacement_format),
            customColonReplacementFormat: sonarrNaming.custom_colon_replacement_format,
            multiEpisodeStyle: multiEpisodeStyleToDb(sonarrNaming.multi_episode_style),
            standardEpisodeFormat: sonarrNaming.standard_episode_format,
            dailyEpisodeFormat: sonarrNaming.daily_episode_format,
            animeEpisodeFormat: sonarrNaming.anime_episode_format,
            seriesFolderFormat: sonarrNaming.series_folder_format,
            seasonFolderFormat: sonarrNaming.season_folder_format,
          };
        },
      };
    }

    if (this.instanceType === 'lidarr') {
      return {
        getByName: getLidarrNaming,
        entityType: 'lidarr_naming',
        toDesiredPayload: (naming) => {
          const lidarrNaming = naming as LidarrNamingRow;
          return {
            renameTracks: lidarrNaming.rename,
            standardTrackFormat: lidarrNaming.standard_track_format,
            multiDiscTrackFormat: lidarrNaming.multi_disc_track_format,
            artistFolderFormat: lidarrNaming.artist_folder_format,
            replaceIllegalCharacters: lidarrNaming.replace_illegal_characters,
            colonReplacementFormat: colonReplacementToDb(lidarrNaming.colon_replacement_format),
          };
        },
      };
    }

    return null;
  }

  protected getMediaManagementSyncConfig(): MediaManagementSyncConfig {
    if (this.hasPreviewConfig()) {
      const previewConfig = parseMediaManagementPreviewConfig(this.getPreviewConfig());
      if (!previewConfig) {
        throw new Error('Invalid reviewed media-management configuration');
      }
      return previewConfig;
    }

    return arrSyncQueries.getMediaManagementSync(this.instanceId);
  }

  protected getSyncArrType(): SyncArrType | null {
    if (this.instanceType === 'radarr' || this.instanceType === 'sonarr' || this.instanceType === 'lidarr') {
      return this.instanceType;
    }

    return null;
  }

  protected assertMediaManagementSubsectionSupported(
    subsection: MediaManagementSubsection,
    instanceType: SyncArrType
  ): void {
    const reason = getUnsupportedMediaManagementSubsectionReason(instanceType, subsection);
    if (!reason) {
      return;
    }

    throw new Error(
      JSON.stringify({
        section: 'mediaManagement',
        subsection,
        code: 'unsupported_arr_type',
        reason,
      })
    );
  }

  protected mapPropersRepacks(pcdValue: string): ArrPropersAndRepacks {
    const mapping: Record<string, ArrPropersAndRepacks> = {
      doNotPrefer: 'doNotPrefer',
      preferAndUpgrade: 'preferAndUpgrade',
      doNotUpgradeAutomatically: 'doNotUpgrade',
    };
    return mapping[pcdValue] ?? 'doNotPrefer';
  }

  protected getQualityApiMappings(cache: PCDCache): Promise<Map<string, string>> {
    if (this.instanceType === 'radarr' || this.instanceType === 'sonarr' || this.instanceType === 'lidarr') {
      return getQualityApiMappings(cache, this.instanceType).then((lookup) => lookup.qualityToApiName);
    }
    return Promise.resolve(new Map<string, string>());
  }

  protected resolveMediaSettingsSource(): {
    getByName: (
      cache: PCDCache,
      configName: string
    ) => Promise<RadarrMediaSettingsRow | SonarrMediaSettingsRow | LidarrMediaSettingsRow | null>;
    entityType: 'radarr_media_settings' | 'sonarr_media_settings' | 'lidarr_media_settings';
  } | null {
    if (this.instanceType === 'radarr') {
      return {
        getByName: getRadarrMediaSettings,
        entityType: 'radarr_media_settings',
      };
    }

    if (this.instanceType === 'sonarr') {
      return {
        getByName: getSonarrMediaSettings,
        entityType: 'sonarr_media_settings',
      };
    }

    if (this.instanceType === 'lidarr') {
      return {
        getByName: getLidarrMediaSettings,
        entityType: 'lidarr_media_settings',
      };
    }

    return null;
  }

  protected resolveQualityDefinitionsSource(): {
    getByName: (cache: PCDCache, configName: string) => Promise<QualityDefinitionsConfig | null>;
    entityType: 'radarr_quality_definitions' | 'sonarr_quality_definitions' | 'lidarr_quality_definitions';
  } | null {
    if (this.instanceType === 'radarr') {
      return {
        getByName: getRadarrQualityDefs,
        entityType: 'radarr_quality_definitions',
      };
    }

    if (this.instanceType === 'sonarr') {
      return {
        getByName: getSonarrQualityDefs,
        entityType: 'sonarr_quality_definitions',
      };
    }

    if (this.instanceType === 'lidarr') {
      return {
        getByName: getLidarrQualityDefs,
        entityType: 'lidarr_quality_definitions',
      };
    }

    return null;
  }

  protected applyConfigUpdates<TConfig extends Record<string, unknown>>(
    existingConfig: TConfig,
    updates: Record<string, unknown>
  ): {
    updatedConfig: TConfig;
    appliedFields: string[];
    missingFields: string[];
  } {
    const updatedConfig: Record<string, unknown> = { ...existingConfig };
    const appliedFields: string[] = [];
    const missingFields: string[] = [];

    for (const [field, value] of Object.entries(updates)) {
      if (Object.hasOwn(existingConfig, field)) {
        updatedConfig[field] = value;
        appliedFields.push(field);
      } else {
        missingFields.push(field);
      }
    }

    appliedFields.sort();
    missingFields.sort();

    return {
      updatedConfig: updatedConfig as TConfig,
      appliedFields,
      missingFields,
    };
  }

  protected getUnmanagedConfigFields(existingConfig: Record<string, unknown>, managedFields: string[]): string[] {
    const managed = new Set(['id', ...managedFields]);
    return Object.keys(existingConfig)
      .filter((field) => !managed.has(field))
      .sort();
  }

  protected getTrashNamingSelection(): { sourceId: number; itemName: string } | null {
    const selections = trashGuideSyncQueries.getSelectionsByInstance(this.instanceId);
    const namingSel = selections.find((s) => s.sectionType === 'naming');
    if (!namingSel) return null;
    return { sourceId: namingSel.sourceId, itemName: namingSel.itemName };
  }

  protected getTrashQualityDefinitionsSelection(): {
    sourceId: number;
    itemName: string;
  } | null {
    const selections = trashGuideSyncQueries.getSelectionsByInstance(this.instanceId);
    const qdSel = selections.find((s) => s.sectionType === 'qualityDefinitions');
    if (!qdSel) return null;
    return { sourceId: qdSel.sourceId, itemName: qdSel.itemName };
  }
}
