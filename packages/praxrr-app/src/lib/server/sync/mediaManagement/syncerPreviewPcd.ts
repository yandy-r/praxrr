/**
 * Media management preview layer: PCD media settings and naming previews.
 */

import { getCache } from '$pcd/index.ts';
import type { ArrMediaManagementConfig, ArrNamingConfig } from '$arr/types.ts';
import { logger } from '$logger/logger.ts';
import { diffSingletonEntity } from '../preview/sectionDiffs.ts';
import type { EntityChange } from '../preview/types.ts';
import type { SyncArrType } from '../mappings.ts';
import {
  LIDARR_UNSUPPORTED_FIELD_REASON,
  LIDARR_NAMING_SOURCE_FIELD_REASON,
  readConfigId,
  type MediaManagementReviewAccumulator,
  LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS,
} from './syncerTypes.ts';
import { MediaManagementSyncerCore } from './syncerCore.ts';

export abstract class MediaManagementPcdPreviewSyncer extends MediaManagementSyncerCore {
  protected async generateMediaSettingsPreview(
    databaseId: number | null,
    configName: string | null,
    instanceType: SyncArrType,
    review: MediaManagementReviewAccumulator
  ): Promise<EntityChange | null> {
    this.assertMediaManagementSubsectionSupported('mediaSettings', instanceType);

    if (!databaseId || !configName) {
      await logger.warn('Media settings preview skipped because it is not configured', {
        source: 'Preview:MediaManagement',
        meta: {
          instanceId: this.instanceId,
          subsection: 'mediaSettings',
          code: 'missing_optional_config',
        },
      });
      return null;
    }

    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Preview:MediaSettings',
        meta: { instanceId: this.instanceId },
      });
      return null;
    }

    const mediaSettingsSource = this.resolveMediaSettingsSource();
    if (!mediaSettingsSource) {
      await logger.warn(`Unsupported instance type for media settings preview: ${this.instanceType}`, {
        source: 'Preview:MediaSettings',
        meta: { instanceId: this.instanceId, subsection: 'mediaSettings' },
      });
      return null;
    }

    const mediaSettings = await mediaSettingsSource.getByName(cache, configName);
    if (!mediaSettings) {
      await logger.debug(`Media settings config "${configName}" not found in ${mediaSettingsSource.entityType}`, {
        source: 'Preview:MediaSettings',
        meta: {
          instanceId: this.instanceId,
          configName,
          subsection: 'mediaSettings',
          entityType: mediaSettingsSource.entityType,
        },
      });
      return null;
    }

    review.pcd.mediaSettingsSource = {
      sourceKind: 'pcd',
      databaseId,
      entityType: mediaSettingsSource.entityType,
      configName,
      row: mediaSettings,
    };
    review.selections.mediaSettings = {
      sourceKind: 'pcd',
      databaseId,
      entityType: mediaSettingsSource.entityType,
      configName,
    };

    const existingConfig = (await this.client.getMediaManagementConfig()) as ArrMediaManagementConfig;
    const managedUpdates = {
      downloadPropersAndRepacks: this.mapPropersRepacks(mediaSettings.propers_repacks),
      enableMediaInfo: mediaSettings.enable_media_info,
    };

    let updatedConfig: ArrMediaManagementConfig = {
      ...existingConfig,
      ...managedUpdates,
    };
    let appliedFields = Object.keys(managedUpdates).sort();
    let missingFields: string[] = [];
    if (this.instanceType === 'lidarr') {
      const applied = this.applyConfigUpdates(existingConfig, managedUpdates);
      updatedConfig = applied.updatedConfig;
      appliedFields = applied.appliedFields;
      missingFields = applied.missingFields;
      review.arr.mediaSettingsCurrent = existingConfig as Record<string, unknown>;
      review.capabilities.mediaSettings = {
        observedFields: Object.keys(existingConfig).sort(),
        appliedFields,
        missingFields,
      };
      if (applied.appliedFields.length === 0) {
        await logger.warn('No supported Lidarr media settings fields available to preview', {
          source: 'Preview:MediaSettings',
          meta: {
            instanceId: this.instanceId,
            configName,
            subsection: 'mediaSettings',
            missingFields: applied.missingFields,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
          },
        });
        return null;
      }

      if (applied.missingFields.length > 0) {
        await logger.warn('Skipping unsupported Lidarr media settings fields', {
          source: 'Preview:MediaSettings',
          meta: {
            instanceId: this.instanceId,
            configName,
            missingFields: applied.missingFields,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
            subsection: 'mediaSettings',
          },
        });
      }
    }

    review.arr.mediaSettingsCurrent = existingConfig as Record<string, unknown>;
    review.capabilities.mediaSettings ??= {
      observedFields: Object.keys(existingConfig).sort(),
      appliedFields,
      missingFields,
    };
    review.desired.mediaSettings = {
      name: configName,
      sourceKind: 'pcd',
      payload: updatedConfig as Record<string, unknown>,
      remoteId: readConfigId(existingConfig),
    };

    return diffSingletonEntity({
      entityType: 'mediaSettings',
      name: configName,
      desiredEntity: updatedConfig,
      currentEntity: existingConfig,
      currentRemoteId: (entity) => entity.id,
    });
  }

  protected async generateNamingPreview(
    databaseId: number | null,
    configName: string | null,
    instanceType: SyncArrType,
    review: MediaManagementReviewAccumulator
  ): Promise<EntityChange | null> {
    this.assertMediaManagementSubsectionSupported('naming', instanceType);

    if (!databaseId || !configName) {
      await logger.warn('Naming preview skipped because it is not configured', {
        source: 'Preview:MediaManagement',
        meta: {
          instanceId: this.instanceId,
          subsection: 'naming',
          code: 'missing_optional_config',
        },
      });
      return null;
    }

    const cache = getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}`, {
        source: 'Preview:Naming',
        meta: { instanceId: this.instanceId },
      });
      return null;
    }

    const namingSource = this.resolveNamingSource();
    if (!namingSource) {
      await logger.warn(`Unsupported instance type for naming preview: ${this.instanceType}`, {
        source: 'Preview:Naming',
        meta: { instanceId: this.instanceId, subsection: 'naming' },
      });
      return null;
    }

    const namingConfig = await namingSource.getByName(cache, configName);
    if (!namingConfig) {
      await logger.debug(`Naming config "${configName}" not found in ${namingSource.entityType}`, {
        source: 'Preview:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          subsection: 'naming',
          entityType: namingSource.entityType,
        },
      });
      return null;
    }

    review.pcd.namingSource = {
      sourceKind: 'pcd',
      databaseId,
      entityType: namingSource.entityType,
      configName,
      row: namingConfig,
    };
    review.selections.naming = {
      sourceKind: 'pcd',
      databaseId,
      entityType: namingSource.entityType,
      configName,
    };

    const existingConfig = (await this.client.getNamingConfig()) as ArrNamingConfig;
    const previewConfig = namingSource.toDesiredPayload(namingConfig);
    const currentConfig = existingConfig as Record<string, unknown>;
    let finalConfig: Record<string, unknown> = {
      ...currentConfig,
      ...previewConfig,
    };
    let appliedFields = Object.keys(previewConfig).sort();
    let missingFields: string[] = [];

    if (this.instanceType === 'lidarr') {
      const applied = this.applyConfigUpdates(currentConfig, previewConfig);
      finalConfig = {
        ...currentConfig,
        ...applied.updatedConfig,
      };
      appliedFields = applied.appliedFields;
      missingFields = applied.missingFields;
      review.arr.namingCurrent = currentConfig;
      review.capabilities.naming = {
        observedFields: Object.keys(currentConfig).sort(),
        appliedFields,
        missingFields,
        unsupportedSourceFields: [...LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS],
      };

      if (applied.missingFields.length > 0) {
        await logger.warn('Skipping unsupported Lidarr naming target fields', {
          source: 'Preview:Naming',
          meta: {
            instanceId: this.instanceId,
            configName,
            missingFields: applied.missingFields,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
            subsection: 'naming',
          },
        });
      }

      if (applied.appliedFields.length === 0) {
        await logger.warn('No supported Lidarr naming fields available to preview', {
          source: 'Preview:Naming',
          meta: {
            instanceId: this.instanceId,
            configName,
            reason: LIDARR_UNSUPPORTED_FIELD_REASON,
            subsection: 'naming',
          },
        });
        return null;
      }

      await logger.debug('Skipping unsupported Lidarr naming source fields', {
        source: 'Preview:Naming',
        meta: {
          instanceId: this.instanceId,
          configName,
          subsection: 'naming',
          skippedFields: [...LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS],
          reason: LIDARR_NAMING_SOURCE_FIELD_REASON,
        },
      });
    }

    review.arr.namingCurrent = currentConfig;
    review.capabilities.naming ??= {
      observedFields: Object.keys(currentConfig).sort(),
      appliedFields,
      missingFields,
      unsupportedSourceFields: this.instanceType === 'lidarr' ? [...LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS] : [],
    };
    review.desired.naming = {
      name: configName,
      sourceKind: 'pcd',
      payload: finalConfig,
      remoteId: readConfigId(existingConfig),
    };

    return diffSingletonEntity({
      entityType: 'naming',
      name: configName,
      desiredEntity: finalConfig,
      currentEntity: currentConfig,
      currentRemoteId: (entity) => (entity as { id?: number | null }).id ?? null,
    });
  }
}
