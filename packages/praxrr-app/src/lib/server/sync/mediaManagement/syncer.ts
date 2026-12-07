/**
 * Media management syncer
 * Syncs media management settings from PCD to arr instances
 *
 * Handles three types of configs per arr_type (radarr, sonarr, lidarr):
 * 1. Media Settings (downloadPropersAndRepacks, enableMediaInfo)
 * 2. Naming (arr-specific naming formats, folder formats)
 * 3. Quality Definitions (quality size limits per mapping)
 *
 * Flow for each:
 * 1. GET existing config from arr
 * 2. Fetch settings from PCD
 * 3. Modify only the fields we care about
 * 4. PUT the full config back to arr
 */
import type { SyncResult } from '../base.ts';
import type { SyncEntityOutcome, SyncOutcomeEntityType } from '../types.ts';
import { sanitizeArrWriteError } from '../sanitizeArrWriteError.ts';
import { logger } from '#logger/logger.ts';
import type { MediaManagementPreview } from '../preview/types.ts';
import { getUnsupportedSyncSectionReason, isSyncSectionSupported } from '../mappings.ts';
import {
  type MediaSubsectionResult,
  type MediaManagementPreparedExecutionContext,
  createReviewAccumulator,
} from './syncerTypes.ts';
import { MediaManagementQualityWriteSyncer } from './syncerWritesQuality.ts';

export class MediaManagementSyncer extends MediaManagementQualityWriteSyncer {
  protected get syncType(): string {
    return 'media management';
  }

  override async generatePreview(): Promise<Readonly<MediaManagementPreview>> {
    try {
      await logger.info(`Generating media management preview for "${this.instanceName}"`, {
        source: 'Preview:MediaManagement',
        meta: { instanceId: this.instanceId },
      });

      const instanceType = this.getSyncArrType();
      if (!instanceType) {
        await logger.warn('Media management preview unsupported for this arr type', {
          source: 'Preview:MediaManagement',
          meta: { instanceId: this.instanceId },
        });
        throw new Error(
          JSON.stringify({
            section: 'mediaManagement',
            code: 'unsupported_arr_type',
            reason: 'Media management preview is not supported for this arr instance type',
          })
        );
      }

      if (!isSyncSectionSupported(instanceType, 'mediaManagement')) {
        await logger.error(`Media management preview unsupported for ${instanceType}`, {
          source: 'Preview:MediaManagement',
          meta: { instanceId: this.instanceId, instanceType },
        });
        throw new Error(
          JSON.stringify({
            section: 'mediaManagement',
            code: 'unsupported_section',
            reason:
              getUnsupportedSyncSectionReason(instanceType, 'mediaManagement') ??
              `Media management preview is not supported for ${instanceType}`,
          })
        );
      }

      const syncConfig = this.getMediaManagementSyncConfig();
      const review = createReviewAccumulator(syncConfig, instanceType);

      const mediaSettings = await this.generateMediaSettingsPreview(
        syncConfig.mediaSettingsDatabaseId,
        syncConfig.mediaSettingsConfigName,
        instanceType,
        review
      );
      const naming =
        syncConfig.namingDatabaseId && syncConfig.namingConfigName
          ? await this.generateNamingPreview(
              syncConfig.namingDatabaseId,
              syncConfig.namingConfigName,
              instanceType,
              review
            )
          : await this.generateTrashNamingPreview(this.getTrashNamingSelection(), instanceType, review);
      const qualityDefinitions =
        syncConfig.qualityDefinitionsDatabaseId && syncConfig.qualityDefinitionsConfigName
          ? await this.generateQualityDefinitionsPreview(
              syncConfig.qualityDefinitionsDatabaseId,
              syncConfig.qualityDefinitionsConfigName,
              instanceType,
              review
            )
          : await this.generateTrashQualityDefinitionsPreview(
              this.getTrashQualityDefinitionsSelection(),
              instanceType,
              review
            );

      this.recordPreviewEvidence('mediaManagement', 'pcd', 'selection', review.pcd.selection);
      this.recordPreviewEvidence('mediaManagement', 'pcd', 'mediaSettingsSource', review.pcd.mediaSettingsSource);
      this.recordPreviewEvidence('mediaManagement', 'pcd', 'namingSource', review.pcd.namingSource);
      this.recordPreviewEvidence(
        'mediaManagement',
        'pcd',
        'qualityDefinitionsSource',
        review.pcd.qualityDefinitionsSource
      );
      this.recordPreviewEvidence('mediaManagement', 'pcd', 'qualityApiMappings', review.pcd.qualityApiMappings);
      this.recordPreviewEvidence('mediaManagement', 'pcd', 'transformedDesiredValues', review.desired);
      this.recordPreviewEvidence('mediaManagement', 'arr', 'target', review.arr.target);
      this.recordPreviewEvidence('mediaManagement', 'arr', 'mediaSettingsCurrent', review.arr.mediaSettingsCurrent);
      this.recordPreviewEvidence('mediaManagement', 'arr', 'namingCurrent', review.arr.namingCurrent);
      this.recordPreviewEvidence(
        'mediaManagement',
        'arr',
        'qualityDefinitionsCurrent',
        review.arr.qualityDefinitionsCurrent
      );
      this.recordPreviewEvidence('mediaManagement', 'arr', 'capabilities', review.capabilities);
      this.preparePreviewExecution({
        section: 'mediaManagement',
        config: syncConfig,
        desired: review.desired,
        materialPlan: {
          arrType: instanceType,
          subsectionOrder: ['mediaSettings', 'naming', 'qualityDefinitions'],
          selections: review.selections,
          capabilities: review.capabilities,
        },
        currentGuards: {
          mediaSettings: review.arr.mediaSettingsCurrent,
          naming: review.arr.namingCurrent,
          qualityDefinitions: review.arr.qualityDefinitionsCurrent,
        },
      } satisfies MediaManagementPreparedExecutionContext);

      await logger.info(`Generated media management preview for "${this.instanceName}"`, {
        source: 'Preview:MediaManagement',
        meta: {
          instanceId: this.instanceId,
          section: 'mediaManagement',
          mediaSettingsAction: mediaSettings?.action ?? null,
          namingAction: naming?.action ?? null,
          qualityDefinitionChanges: qualityDefinitions.length,
        },
      });

      return {
        section: 'mediaManagement',
        mediaSettings,
        naming,
        qualityDefinitions,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';

      await logger.error(`Failed to generate media management preview for "${this.instanceName}"`, {
        source: 'Preview:MediaManagement',
        meta: { instanceId: this.instanceId, error: errorMsg },
      });

      throw error instanceof Error ? error : new Error(errorMsg);
    }
  }

  /**
   * Override sync to handle multiple config types
   */
  override async sync(): Promise<SyncResult> {
    const prepared = this.getPreparedExecutionContext<MediaManagementPreparedExecutionContext>();
    const syncConfig = prepared?.config ?? this.getMediaManagementSyncConfig();
    const arrType = this.getSyncArrType();
    let totalSynced = 0;
    const errors: string[] = [];
    const outcomes: SyncEntityOutcome[] = [];

    /**
     * Run one subsection write and fold its terminal result into totals + a single
     * confirmed outcome. `noop` emits nothing (nothing was attempted); a thrown Arr
     * write is caught here and classified via {@link sanitizeArrWriteError}.
     */
    const runSubsection = async (
      entityType: SyncOutcomeEntityType,
      name: string,
      run: () => Promise<MediaSubsectionResult>
    ): Promise<void> => {
      let res: MediaSubsectionResult;
      try {
        res = await run();
      } catch (error) {
        const { reason, protectedDetails } = sanitizeArrWriteError(error);
        errors.push(`${entityType}: ${reason}`);
        await logger.error(`Failed to sync ${entityType}`, {
          source: 'Sync:MediaManagement',
          meta: { instanceId: this.instanceId, ...protectedDetails },
        });
        if (arrType) {
          outcomes.push({
            section: 'mediaManagement',
            arrType,
            entityType,
            name,
            action: 'update',
            status: 'failed',
            remoteId: null,
            reason,
          });
        }
        return;
      }

      if (res.status === 'noop') {
        return;
      }
      if (res.status === 'success') {
        totalSynced++;
      }
      if (res.status === 'failed' && res.reason) {
        errors.push(`${entityType}: ${res.reason}`);
      }
      if (arrType) {
        outcomes.push({
          section: 'mediaManagement',
          arrType,
          entityType,
          name,
          action: 'update',
          status: res.status,
          remoteId: res.remoteId ?? null,
          reason: res.status === 'success' ? null : (res.reason ?? null),
        });
      }
    };

    if (prepared) {
      if (!arrType || prepared.materialPlan.arrType !== arrType) {
        return {
          success: false,
          itemsSynced: 0,
          error: 'Prepared media-management context does not match the target arr type.',
          outcomes: [],
        };
      }

      const desired = prepared.desired;
      if (desired.mediaSettings) {
        await runSubsection('mediaSettings', desired.mediaSettings.name, () =>
          this.syncPreparedSingleton('mediaSettings', desired.mediaSettings!, prepared.currentGuards.mediaSettings)
        );
      }
      if (desired.naming) {
        await runSubsection('naming', desired.naming.name, () =>
          this.syncPreparedSingleton('naming', desired.naming!, prepared.currentGuards.naming)
        );
      }
      if (desired.qualityDefinitions) {
        await runSubsection('qualityDefinitions', desired.qualityDefinitions.name, () =>
          this.syncPreparedQualityDefinitions(desired.qualityDefinitions!, prepared.currentGuards.qualityDefinitions)
        );
      }

      const success = errors.length === 0;
      return {
        success,
        itemsSynced: totalSynced,
        error: errors.length > 0 ? errors.join('; ') : undefined,
        outcomes,
      };
    }

    let trashNamingSelection: { sourceId: number; itemName: string } | null = null;
    let trashQualityDefinitionsSelection: { sourceId: number; itemName: string } | null = null;
    let hasTrashNaming = false;
    let hasTrashQualityDefs = false;

    if (!syncConfig.namingDatabaseId) {
      try {
        trashNamingSelection = this.getTrashNamingSelection();
        hasTrashNaming = !!trashNamingSelection;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        await logger.error(`Failed to load TRaSH naming selection`, {
          source: 'Sync:MediaManagement',
          meta: { instanceId: this.instanceId, error: msg },
        });
      }
    }

    if (!syncConfig.qualityDefinitionsDatabaseId) {
      try {
        trashQualityDefinitionsSelection = this.getTrashQualityDefinitionsSelection();
        hasTrashQualityDefs = !!trashQualityDefinitionsSelection;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        await logger.error(`Failed to load TRaSH quality-definition selection`, {
          source: 'Sync:MediaManagement',
          meta: { instanceId: this.instanceId, error: msg },
        });
      }
    }

    await logger.info(`Starting media management sync for "${this.instanceName}"`, {
      source: 'Sync:MediaManagement',
      meta: {
        instanceId: this.instanceId,
        hasMediaSettings: !!syncConfig.mediaSettingsDatabaseId && !!syncConfig.mediaSettingsConfigName,
        hasNaming: !!syncConfig.namingDatabaseId && !!syncConfig.namingConfigName,
        hasQualityDefs: !!syncConfig.qualityDefinitionsDatabaseId && !!syncConfig.qualityDefinitionsConfigName,
        hasTrashNaming,
        hasTrashQualityDefs,
      },
    });

    // Sync media settings if configured (both database and config name required)
    if (syncConfig.mediaSettingsDatabaseId && syncConfig.mediaSettingsConfigName) {
      const databaseId = syncConfig.mediaSettingsDatabaseId;
      const configName = syncConfig.mediaSettingsConfigName;
      await runSubsection('mediaSettings', configName, () => this.syncMediaSettings(databaseId, configName));
    }

    // Sync naming: PCD first, TRaSH fallback
    if (syncConfig.namingDatabaseId && syncConfig.namingConfigName) {
      const databaseId = syncConfig.namingDatabaseId;
      const configName = syncConfig.namingConfigName;
      await runSubsection('naming', configName, () => this.syncNaming(databaseId, configName));
    } else {
      await runSubsection('naming', trashNamingSelection?.itemName ?? 'naming', () =>
        this.syncTrashNaming(trashNamingSelection)
      );
    }

    // Sync quality definitions: PCD first, TRaSH fallback
    if (syncConfig.qualityDefinitionsDatabaseId && syncConfig.qualityDefinitionsConfigName) {
      const databaseId = syncConfig.qualityDefinitionsDatabaseId;
      const configName = syncConfig.qualityDefinitionsConfigName;
      await runSubsection('qualityDefinitions', configName, () => this.syncQualityDefinitions(databaseId, configName));
    } else {
      await runSubsection(
        'qualityDefinitions',
        trashQualityDefinitionsSelection?.itemName ?? 'qualityDefinitions',
        () => this.syncTrashQualityDefinitions(trashQualityDefinitionsSelection)
      );
    }

    const success = errors.length === 0;
    const result: SyncResult = {
      success,
      itemsSynced: totalSynced,
      error: errors.length > 0 ? errors.join('; ') : undefined,
      outcomes,
    };

    await logger.info(`Completed media management sync for "${this.instanceName}"`, {
      source: 'Sync:MediaManagement',
      meta: { instanceId: this.instanceId, ...result },
    });

    return result;
  }

  protected async fetchFromPcd(): Promise<unknown[]> {
    return [];
  }

  protected transformToArr(_pcdData: unknown[]): unknown[] {
    void _pcdData;
    return [];
  }

  protected async pushToArr(_arrData: unknown[]): Promise<void> {
    void _arrData;
    // Not used
  }
}
