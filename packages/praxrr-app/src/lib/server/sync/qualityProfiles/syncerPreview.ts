/**
 * Quality profile preview layer: section preview and empty-selection prune preview.
 */

import type { BaseArrClient } from '#arr/base.ts';
import { logger } from '#logger/logger.ts';
import { blockedPrunesField, markManagedDeletes, planPreviewPrunes } from '../ownership/previewPrunes.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { type ArrManagedEntity, arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import { getAllQualities } from '../mappings.ts';
import type { QualityProfilesPreview, SyncPreviewSectionResult } from '../preview/types.ts';
import {
  CUSTOM_FORMAT_ARRAY_KEY_STRATEGIES,
  diffEntityCollection,
  QUALITY_PROFILE_ARRAY_KEY_STRATEGIES,
} from '../preview/sectionDiffs.ts';
import { previewCustomFormats } from '../customFormats/syncer.ts';
import { normalizeCustomFormatForPreview } from '../customFormats/transformer.ts';
import { normalizeQualityProfileForPreview, type QualityProfileComparableInput } from './transformer.ts';
import type { ArrCustomFormat, ArrQualityProfilePayload } from '#arr/types.ts';
import {
  type QualityProfilesPreviewConfig,
  type PreviewComparableCustomFormat,
  type PreviewComparableQualityProfile,
  type PreparedCustomFormatWrite,
  type PreparedQualityProfileBatch,
  mapEntries,
  projectBatchEvidence,
  mergePreviewFormatIdMap,
} from './syncerTypes.ts';
import { QualityProfileWriteSyncer } from './syncerWrites.ts';

export abstract class QualityProfilePreviewSyncer extends QualityProfileWriteSyncer {
  /**
   * Generate a read-only preview diff for quality profiles.
   */
  override async generatePreview(): Promise<Readonly<SyncPreviewSectionResult>> {
    try {
      await logger.info(`Generating quality profile preview for "${this.instanceName}"`, {
        source: 'Preview:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          instanceType: this.instanceType,
        },
      });

      const effectiveConfig = this.getQualityProfilesSyncConfig();
      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'effectiveConfig', effectiveConfig);
      // Read-only: TRaSH namespaces are predicted, never persisted, while previewing.
      const batches = await this.fetchSyncBatches(undefined, effectiveConfig, 'predict');
      if (this.hasPreviewReviewRecorder()) {
        this.recordPreviewEvidence('qualityProfiles', 'pcd', 'sourceBatches', batches.map(projectBatchEvidence));
      }
      const totalProfiles = batches.reduce((sum, batch) => sum + batch.profiles.length, 0);

      // Opt-in pruning policy is read fresh for every preview so a toggle takes effect on the next
      // review. Evidence binds both the policy and the ledger the plan was derived from.
      const pruneEnabled = arrInstancesQueries.isPruneRemovedManagedEnabled(this.instanceId);
      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'pruneEnabled', pruneEnabled);
      const ledger = pruneEnabled ? arrManagedEntitiesQueries.listForSection(this.instanceId, 'qualityProfiles') : [];
      if (pruneEnabled) {
        // Timestamps change on every confirmed write; only identity fields bind the review.
        this.recordPreviewEvidence(
          'qualityProfiles',
          'pcd',
          'managedLedger',
          ledger.map(({ entityType, remoteId, arrName, pcdName, databaseId, sourceKind }) => ({
            entityType,
            remoteId,
            arrName,
            pcdName,
            databaseId,
            sourceKind,
          }))
        );
      }
      const pruneLedger = pruneEnabled && ledger.length > 0 ? ledger : null;

      if (totalProfiles === 0) {
        if (pruneLedger) return await this.generateEmptySelectionPrunePreview(effectiveConfig, pruneLedger);
        this.preparePreviewExecution({
          section: 'qualityProfiles',
          config: effectiveConfig,
          desired: { batches: [] },
          materialPlan: { arrType: this.instanceType, batchOrder: [], prunes: [] },
          currentGuards: { customFormats: [], qualityProfiles: [] },
        });
        return {
          section: 'qualityProfiles',
          customFormats: [],
          qualityProfiles: [],
        };
      }

      const allArrCustomFormats = await this.client.getCustomFormats();
      this.recordPreviewEvidence('qualityProfiles', 'arr', 'customFormats', allArrCustomFormats);
      let allPreviewFormatIdMap = new Map(allArrCustomFormats.map((f) => [f.name, f.id!]));
      const allArrProfiles = await this.client.getQualityProfiles();
      this.recordPreviewEvidence('qualityProfiles', 'arr', 'qualityProfiles', allArrProfiles);
      const existingProfilesMap = new Map(allArrProfiles.map((p) => [p.name, p.id]));

      const qualityMappings = await this.getQualityMappings(batches);
      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'qualityMappings', mapEntries(qualityMappings));
      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'qualityCapabilities', {
        arrType: this.instanceType,
        qualities: getAllQualities(this.instanceType),
      });

      const desiredCustomFormats: ArrCustomFormat[] = [];
      const desiredProfiles: ArrQualityProfilePayload[] = [];
      const preparedBatches: PreparedQualityProfileBatch[] = [];
      /** Per-batch pcdFormatIdMap from first pass to avoid calling previewCustomFormats twice. */
      const batchPcdFormatIdMaps: Map<string, number>[] = [];
      const preparedCustomFormatsByBatch: PreparedCustomFormatWrite[][] = [];
      const capturedCustomFormatClient = {
        getCustomFormats: async () => allArrCustomFormats,
      } as unknown as BaseArrClient;

      // One running counter across batches: reviewed apply resolves formatItems by planned id,
      // so synthetic ids must be unique across the whole plan, not per batch.
      let nextSyntheticId = -1;
      for (const batch of batches) {
        const preview = await previewCustomFormats(
          capturedCustomFormatClient,
          this.instanceId,
          this.instanceType,
          batch.customFormats,
          batch.suffix,
          nextSyntheticId
        );
        const { preparedFormats, pcdFormatIdMap } = preview;
        nextSyntheticId = preview.nextSyntheticId;

        desiredCustomFormats.push(...preparedFormats.map((prepared) => prepared.arrFormat));
        preparedCustomFormatsByBatch.push(
          preparedFormats.map(({ pcdName, arrFormat }) => ({
            pcdName,
            payload: arrFormat,
          }))
        );
        allPreviewFormatIdMap = mergePreviewFormatIdMap(allPreviewFormatIdMap, preparedFormats);
        batchPcdFormatIdMaps.push(pcdFormatIdMap);
      }

      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        const pcdFormatIdMap = batchPcdFormatIdMaps[i]!;
        const batchProfiles = this.buildQualityProfilesPayloads(
          batch.profiles,
          batch.suffix,
          pcdFormatIdMap,
          allPreviewFormatIdMap,
          qualityMappings
        );
        desiredProfiles.push(...batchProfiles);
        preparedBatches.push({
          sourceKind: batch.sourceKind,
          sourceLabel: batch.sourceLabel,
          databaseId: batch.databaseId,
          suffix: batch.suffix,
          trashNamespace: batch.trashNamespace,
          customFormats: preparedCustomFormatsByBatch[i]!,
          qualityProfiles: batchProfiles.map((payload, profileIndex) => ({
            pcdName: batch.profiles[profileIndex]!.pcdProfile.name,
            payload,
            remoteId: existingProfilesMap.get(payload.name) ?? null,
          })),
        });
      }

      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'desiredPayloads', {
        arrType: this.instanceType,
        customFormats: desiredCustomFormats,
        qualityProfiles: desiredProfiles,
      });

      const customFormatChanges = diffEntityCollection<PreviewComparableCustomFormat, PreviewComparableCustomFormat>({
        entityType: 'customFormat',
        desiredEntities: desiredCustomFormats as unknown as readonly PreviewComparableCustomFormat[],
        currentEntities: allArrCustomFormats as unknown as readonly PreviewComparableCustomFormat[],
        desiredName: (entity) => entity.name,
        currentName: (entity) => entity.name,
        desiredComparable: normalizeCustomFormatForPreview,
        currentComparable: normalizeCustomFormatForPreview,
        currentRemoteId: (entity) => entity.id ?? null,
        arrayKeyStrategies: CUSTOM_FORMAT_ARRAY_KEY_STRATEGIES,
      });

      const qualityProfileChanges = diffEntityCollection<
        PreviewComparableQualityProfile,
        PreviewComparableQualityProfile
      >({
        entityType: 'qualityProfile',
        desiredEntities: desiredProfiles as unknown as readonly PreviewComparableQualityProfile[],
        currentEntities: allArrProfiles as unknown as readonly PreviewComparableQualityProfile[],
        desiredName: (entity) => entity.name,
        currentName: (entity) => entity.name,
        desiredComparable: (entity) =>
          normalizeQualityProfileForPreview(entity as QualityProfileComparableInput, this.instanceType),
        currentComparable: (entity) =>
          normalizeQualityProfileForPreview(entity as QualityProfileComparableInput, this.instanceType),
        currentRemoteId: (entity) => existingProfilesMap.get(entity.name) ?? null,
        arrayKeyStrategies: QUALITY_PROFILE_ARRAY_KEY_STRATEGIES,
      });

      const prunePlan = pruneLedger
        ? await planPreviewPrunes({
            client: this.client,
            instanceId: this.instanceId,
            instanceType: this.instanceType,
            reviewed: this.hasPreviewReviewRecorder(),
            ledger: pruneLedger,
            desiredCustomFormats,
            desiredProfiles,
            liveCustomFormats: allArrCustomFormats,
            liveQualityProfiles: allArrProfiles,
          })
        : null;

      const markedCustomFormatChanges = prunePlan
        ? markManagedDeletes(customFormatChanges, 'customFormat', prunePlan.prunes)
        : customFormatChanges;
      const markedQualityProfileChanges = prunePlan
        ? markManagedDeletes(qualityProfileChanges, 'qualityProfile', prunePlan.prunes)
        : qualityProfileChanges;

      const result: QualityProfilesPreview = {
        section: 'qualityProfiles',
        customFormats: markedCustomFormatChanges,
        qualityProfiles: markedQualityProfileChanges,
        ...blockedPrunesField(prunePlan?.blocked ?? []),
      };

      this.preparePreviewExecution({
        section: 'qualityProfiles',
        config: effectiveConfig,
        desired: { batches: preparedBatches },
        materialPlan: {
          arrType: this.instanceType,
          batchOrder: preparedBatches.map(
            (batch) => `${batch.sourceKind}:${batch.databaseId}:${batch.sourceLabel}:${batch.suffix}`
          ),
          prunes: prunePlan?.prunes ?? [],
        },
        currentGuards: {
          customFormats: allArrCustomFormats,
          qualityProfiles: allArrProfiles as unknown as PreviewComparableQualityProfile[],
        },
      });

      await logger.info(`Generated quality profile preview for "${this.instanceName}"`, {
        source: 'Preview:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          profileCount: desiredProfiles.length,
          customFormatCount: desiredCustomFormats.length,
          changes: {
            customFormats: customFormatChanges.length,
            qualityProfiles: qualityProfileChanges.length,
          },
        },
      });

      return result;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';

      await logger.error(`Failed to generate quality profile preview for "${this.instanceName}"`, {
        source: 'Preview:QualityProfiles',
        meta: { instanceId: this.instanceId, error: errorMsg },
      });

      throw error;
    }
  }

  /**
   * No profile is selected but the policy is on and the ledger is non-empty: everything Praxrr
   * created and no longer desires may still be pruned. Live Arr evidence is recorded under the same
   * keys as the normal path so a reviewed apply binds to it.
   */
  protected async generateEmptySelectionPrunePreview(
    effectiveConfig: QualityProfilesPreviewConfig,
    ledger: readonly ArrManagedEntity[]
  ): Promise<QualityProfilesPreview> {
    const allArrCustomFormats = await this.client.getCustomFormats();
    this.recordPreviewEvidence('qualityProfiles', 'arr', 'customFormats', allArrCustomFormats);
    const allArrProfiles = await this.client.getQualityProfiles();
    this.recordPreviewEvidence('qualityProfiles', 'arr', 'qualityProfiles', allArrProfiles);

    const prunePlan = await planPreviewPrunes({
      client: this.client,
      instanceId: this.instanceId,
      instanceType: this.instanceType,
      reviewed: this.hasPreviewReviewRecorder(),
      ledger,
      desiredCustomFormats: [],
      desiredProfiles: [],
      liveCustomFormats: allArrCustomFormats,
      liveQualityProfiles: allArrProfiles,
    });

    const customFormats = markManagedDeletes(
      diffEntityCollection<PreviewComparableCustomFormat, PreviewComparableCustomFormat>({
        entityType: 'customFormat',
        desiredEntities: [],
        currentEntities: allArrCustomFormats as unknown as readonly PreviewComparableCustomFormat[],
        desiredName: (entity) => entity.name,
        currentName: (entity) => entity.name,
        currentRemoteId: (entity) => entity.id ?? null,
        arrayKeyStrategies: CUSTOM_FORMAT_ARRAY_KEY_STRATEGIES,
      }),
      'customFormat',
      prunePlan.prunes
    );
    const qualityProfiles = markManagedDeletes(
      diffEntityCollection<PreviewComparableQualityProfile, PreviewComparableQualityProfile>({
        entityType: 'qualityProfile',
        desiredEntities: [],
        currentEntities: allArrProfiles as unknown as readonly PreviewComparableQualityProfile[],
        desiredName: (entity) => entity.name,
        currentName: (entity) => entity.name,
        currentRemoteId: (entity) => entity.id ?? null,
        arrayKeyStrategies: QUALITY_PROFILE_ARRAY_KEY_STRATEGIES,
      }),
      'qualityProfile',
      prunePlan.prunes
    );

    this.preparePreviewExecution({
      section: 'qualityProfiles',
      config: effectiveConfig,
      desired: { batches: [] },
      materialPlan: { arrType: this.instanceType, batchOrder: [], prunes: prunePlan.prunes },
      currentGuards: {
        customFormats: allArrCustomFormats,
        qualityProfiles: allArrProfiles as unknown as PreviewComparableQualityProfile[],
      },
    });

    return {
      section: 'qualityProfiles',
      customFormats,
      qualityProfiles,
      ...blockedPrunesField(prunePlan.blocked),
    };
  }
}
