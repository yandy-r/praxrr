/**
 * Quality profile syncer
 * Syncs quality profiles from PCD and TRaSH Guide sources to arr instances.
 *
 * Each database's CFs and QPs are synced with an invisible namespace suffix
 * so multiple databases can coexist in the same arr instance. TRaSH Guide profiles
 * are transformed and synced from source-aware TRaSH caches using the same
 * namespacing strategy.
 *
 * Sync order:
 * 1. Group sync selections by database, assign namespace suffixes
 * 2. For each database: sync its custom formats (suffixed) → build per-DB formatIdMap
 * 3. Refresh full CF list from arr → build allFormatIdMap
 * 4. Resolve TRaSH and PCD source batches
 * 5. For each source batch: sync quality profiles (suffixed) using the right lookup maps
 */
import type { SyncResult } from '../base.ts';
import type { SyncEntityOutcome } from '../types.ts';
import { classifySyncFailure } from '../syncHistoryFailure.ts';
import { logger } from '$logger/logger.ts';
import { syncCustomFormats } from '../customFormats/syncer.ts';
import { type SyncedProfileSummary, isQualityProfilesPreparedContext } from './syncerTypes.ts';
import { QualityProfilePreviewSyncer } from './syncerPreview.ts';

export class QualityProfileSyncer extends QualityProfilePreviewSyncer {
  protected get syncType(): string {
    return 'quality profiles';
  }

  /**
   * Override sync to handle the complex quality profile sync flow
   */
  override async sync(): Promise<SyncResult> {
    const preparedContext = this.getPreparedExecutionContext();
    if (preparedContext) {
      if (!isQualityProfilesPreparedContext(preparedContext)) {
        return {
          success: false,
          itemsSynced: 0,
          error: 'Invalid reviewed quality profile execution context',
          outcomes: [],
        };
      }
      if (preparedContext.materialPlan.arrType !== this.instanceType) {
        return {
          success: false,
          itemsSynced: 0,
          error: `Reviewed quality profile plan targets ${preparedContext.materialPlan.arrType}, not ${this.instanceType}`,
          outcomes: [],
        };
      }

      return this.syncPreparedQualityProfiles(preparedContext);
    }

    // Confirmed per-entity outcomes (issue #232). Declared outside the try so a mid-sync throw
    // still returns whatever was captured before the failure (partials are never dropped).
    const outcomes: SyncEntityOutcome[] = [];
    try {
      await logger.info(`Starting quality profile sync for "${this.instanceName}"`, {
        source: 'Sync:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          instanceType: this.instanceType,
        },
      });

      // 1. Fetch profiles and CFs grouped by database (dropped selections → skipped outcomes)
      const batches = await this.fetchSyncBatches(outcomes, undefined, 'allocate');

      const totalProfiles = batches.reduce((sum, b) => sum + b.profiles.length, 0);
      if (totalProfiles === 0) {
        await logger.debug(`No quality profiles to sync for "${this.instanceName}"`, {
          source: 'Sync:QualityProfiles',
          meta: { instanceId: this.instanceId },
        });
        return { success: true, itemsSynced: 0, outcomes };
      }

      // 2. Sync custom formats per-database (each with its namespace suffix)
      for (const batch of batches) {
        const cfResult = await syncCustomFormats(
          this.client,
          this.instanceId,
          this.instanceType,
          batch.customFormats,
          batch.suffix,
          { sourceKind: batch.sourceKind, databaseId: batch.databaseId }
        );
        batch.pcdFormatIdMap = cfResult.pcdFormatIdMap;
        outcomes.push(...cfResult.outcomes);
      }

      // 3. Refresh full CF list from arr (all databases' suffixed CFs)
      const allArrFormats = await this.client.getCustomFormats();
      const allFormatIdMap = new Map(allArrFormats.map((f) => [f.name, f.id!]));

      // 4. Get quality API mappings (use first available database's cache)
      const qualityMappings = await this.getQualityMappings(batches);

      // 5. Sync quality profiles per-database
      const existingProfiles = await this.client.getQualityProfiles();
      const existingMap = new Map(existingProfiles.map((p) => [p.name, p.id]));

      const allSyncedProfiles: SyncedProfileSummary[] = [];
      const failedProfiles = new Set<string>();
      for (const batch of batches) {
        const synced = await this.syncQualityProfiles(
          batch.profiles,
          batch.suffix,
          batch.pcdFormatIdMap,
          allFormatIdMap,
          qualityMappings,
          existingMap,
          failedProfiles,
          outcomes,
          { sourceKind: batch.sourceKind, databaseId: batch.databaseId }
        );
        allSyncedProfiles.push(...synced);
      }

      if (failedProfiles.size > 0) {
        return {
          success: false,
          itemsSynced: allSyncedProfiles.length,
          failedProfiles: [...failedProfiles],
          error: `Failed to sync ${failedProfiles.size} quality profile(s)`,
          outcomes,
        };
      }

      await logger.info(`Completed quality profile sync for "${this.instanceName}"`, {
        source: 'Sync:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          databases: batches.length,
          profiles: allSyncedProfiles.map((p) => ({
            name: p.name,
            action: p.action,
            formats: p.formats.length,
          })),
        },
      });

      return { success: true, itemsSynced: allSyncedProfiles.length, outcomes };
    } catch (error) {
      const failure = classifySyncFailure(error);

      await logger.error(`Failed quality profile sync for "${this.instanceName}"`, {
        source: 'Sync:QualityProfiles',
        meta: { instanceId: this.instanceId, ...failure.protectedDetails },
      });

      return { success: false, itemsSynced: 0, error: failure.message, outcomes };
    }
  }

  // Base class abstract methods - implemented but not used since we override sync()
  protected async fetchFromPcd(): Promise<unknown[]> {
    return [];
  }

  protected transformToArr(_pcdData: unknown[]): unknown[] {
    return [];
  }

  protected async pushToArr(_arrData: unknown[]): Promise<void> {
    // Not used - logic is in sync()
  }
}

export { mergePreviewFormatIdMap } from './syncerTypes.ts';
