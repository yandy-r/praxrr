/**
 * Quality profile fetch layer: builds PCD and TRaSH sync batches.
 */

import type { SyncEntityOutcome } from '../types.ts';
import type { ProfileSelection } from '#db/queries/arrSync.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { type TrashGuideSyncQualityProfileSourceHydration, trashGuideSyncQueries } from '#db/queries/trashGuideSync.ts';
import { getCache, getCachedDatabaseIds } from '#pcd/index.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { logger } from '#logger/logger.ts';
import { getNamespaceSuffix, getTrashGuideNamespaceSuffix } from '../namespace.ts';
import { planTrashNamespaces, resolveTrashSourceProfiles, type TrashSourceResolution } from '../trashSourceProfiles.ts';
import { fetchCustomFormatFromPcd } from '../customFormats/transformer.ts';
import type { PcdCustomFormat } from '../customFormats/transformer.ts';
import { fetchQualityProfileFromPcd, getReferencedCustomFormatNames } from './transformer.ts';
import type { ProfileSyncData, QualityProfilesPreviewConfig, DatabaseSyncBatch } from './syncerTypes.ts';
import { QualityProfileSyncerCore } from './syncerCore.ts';

export abstract class QualityProfileFetchSyncer extends QualityProfileSyncerCore {
  /**
   * Fetch profiles and CFs grouped by database, each with a namespace suffix.
   */
  protected async fetchSyncBatches(
    skippedOutcomes: SyncEntityOutcome[] | undefined,
    resolvedConfig: QualityProfilesPreviewConfig | undefined,
    trashNamespaceMode: 'allocate' | 'predict'
  ): Promise<DatabaseSyncBatch[]> {
    const syncConfig = resolvedConfig ?? this.getQualityProfilesSyncConfig();
    const batches: DatabaseSyncBatch[] = [];
    const byDatabase = new Map<number, typeof syncConfig.selections>();

    for (const selection of syncConfig.selections) {
      const existing = byDatabase.get(selection.databaseId) || [];
      existing.push(selection);
      byDatabase.set(selection.databaseId, existing);
    }

    // Emit one skipped outcome per selected profile that never reaches a write (issue #232, D5).
    const recordSkips = (selections: readonly ProfileSelection[], reason: string): void => {
      if (!skippedOutcomes) {
        return;
      }
      for (const selection of selections) {
        skippedOutcomes.push({
          section: 'qualityProfiles',
          arrType: this.instanceType,
          entityType: 'qualityProfile',
          name: selection.profileName,
          action: 'create',
          status: 'skipped',
          remoteId: null,
          reason,
        });
      }
    };

    for (const [databaseId, selections] of byDatabase) {
      // Skip stale references to deleted databases
      const dbInstance = databaseInstancesQueries.getById(databaseId);
      if (!dbInstance) {
        await logger.warn(`Skipping sync for deleted database ${databaseId}`, {
          source: 'Sync:QualityProfiles',
          meta: {
            instanceId: this.instanceId,
            databaseId,
            profileCount: selections.length,
          },
        });
        recordSkips(selections, `Source database ${databaseId} no longer exists.`);
        continue;
      }

      // Get or create namespace index for this (arr, database) pair
      const namespaceIndex = arrNamespaceQueries.getOrCreate(this.instanceId, databaseId);
      const suffix = getNamespaceSuffix(namespaceIndex);

      await logger.debug(`Database "${dbInstance?.name ?? databaseId}" assigned namespace index ${namespaceIndex}`, {
        source: 'Sync:Namespace',
        meta: {
          instanceId: this.instanceId,
          databaseId,
          databaseName: dbInstance?.name ?? null,
          namespaceIndex,
          suffixCodepoints: [...suffix].map(
            (c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`
          ),
          profileCount: selections.length,
        },
      });

      const cache = getCache(databaseId);
      if (!cache) {
        const cachedIds = getCachedDatabaseIds();

        await logger.warn(`PCD cache not found for database ${databaseId}`, {
          source: 'Sync:QualityProfiles',
          meta: {
            instanceId: this.instanceId,
            requestedDatabaseId: databaseId,
            cachedDatabaseIds: cachedIds,
            databaseExists: !!dbInstance,
            databaseEnabled: dbInstance?.enabled ?? null,
            databaseName: dbInstance?.name ?? null,
          },
        });
        recordSkips(selections, `PCD cache not available for database ${databaseId}.`);
        continue;
      }

      const profiles: ProfileSyncData[] = [];
      const customFormats = new Map<string, PcdCustomFormat>();

      for (const selection of selections) {
        // Fetch the quality profile
        const pcdProfile = await fetchQualityProfileFromPcd(cache, selection.profileName, this.instanceType);
        if (!pcdProfile) {
          await logger.warn(`Quality profile "${selection.profileName}" not found in database ${databaseId}`, {
            source: 'Sync:QualityProfiles',
            meta: {
              instanceId: this.instanceId,
              profileName: selection.profileName,
            },
          });
          recordSkips([selection], `Quality profile "${selection.profileName}" not found in its source database.`);
          continue;
        }

        // Get referenced custom format names
        const referencedFormatNames = await getReferencedCustomFormatNames(
          cache,
          selection.profileName,
          this.instanceType
        );

        profiles.push({ pcdProfile, referencedFormatNames });

        // Fetch custom formats (dedupe by name within this database)
        for (const formatName of referencedFormatNames) {
          if (!customFormats.has(formatName)) {
            const pcdFormat = await fetchCustomFormatFromPcd(cache, formatName);
            if (pcdFormat) {
              customFormats.set(formatName, pcdFormat);
            }
          }
        }
      }

      if (profiles.length > 0) {
        batches.push({
          sourceKind: 'pcd',
          sourceLabel: dbInstance?.name ?? `database:${databaseId}`,
          databaseId,
          suffix,
          profiles,
          customFormats,
          pcdFormatIdMap: new Map(),
        });
      }
    }

    const trashBatches = await this.fetchTrashSyncBatches(
      trashGuideSyncQueries.getQualityProfileSourceHydrationByInstance(this.instanceId),
      trashNamespaceMode,
      skippedOutcomes
    );
    batches.push(...trashBatches);

    return batches;
  }

  protected async fetchTrashSyncBatches(
    sourceHydrations: TrashGuideSyncQualityProfileSourceHydration[],
    trashNamespaceMode: 'allocate' | 'predict',
    skippedOutcomes?: SyncEntityOutcome[]
  ): Promise<DatabaseSyncBatch[]> {
    const sourceInputs: unknown[] = [];
    // Every hydrated source with selections, in hydration order (feeds the namespace plan).
    const resolutions: TrashSourceResolution[] = [];
    const pending: Omit<DatabaseSyncBatch, 'suffix' | 'trashNamespace'>[] = [];
    this.recordPreviewEvidence('qualityProfiles', 'pcd', 'trashSelections', sourceHydrations);

    // Emit one skipped outcome per user-selected TRaSH profile that never reaches a write
    // (issue #232, D5) — mirrors the PCD path's recordSkips so a selected profile is never
    // silently absent from the confirmed outcomes.
    const recordTrashSkips = (names: readonly string[], reason: string): void => {
      if (!skippedOutcomes) {
        return;
      }
      for (const profileName of names) {
        skippedOutcomes.push({
          section: 'qualityProfiles',
          arrType: this.instanceType,
          entityType: 'qualityProfile',
          name: profileName,
          action: 'create',
          status: 'skipped',
          remoteId: null,
          reason,
        });
      }
    };

    for (const sourceHydration of sourceHydrations) {
      if (sourceHydration.selectedQualityProfiles.length === 0) {
        continue;
      }

      const resolution = await resolveTrashSourceProfiles(sourceHydration, this.instanceType, {
        logSource: 'Sync:QualityProfiles',
        instanceId: this.instanceId,
        rowParseFailedMessage: 'Failed to parse TRaSH cache row while building quality profile sync batches',
        allRowsMalformedMessage: (sourceName) =>
          `Failed to parse all TRaSH cache rows for source "${sourceName}" during quality profile batch build`,
        someRowsMalformedMessage: 'Some TRaSH cache rows were malformed while building quality profile sync batches',
      });
      resolutions.push(resolution);
      if (resolution.status === 'unavailable') {
        sourceInputs.push({
          sourceHydration,
          source: resolution.source,
          cachedRows: [],
        });
        recordTrashSkips(
          sourceHydration.selectedQualityProfiles,
          `TRaSH source ${sourceHydration.sourceId} is unavailable or does not match this arr type.`
        );
        continue;
      }

      const { source, cachedRows } = resolution;
      sourceInputs.push({
        sourceHydration,
        source: {
          id: source.id,
          name: source.name,
          arrType: source.arr_type,
          scoreProfile: source.score_profile,
          enabled: source.enabled,
          lastCommitHash: source.last_commit_hash,
        },
        cachedRows: cachedRows.map((row) => ({
          trashId: row.trashId,
          entityType: row.entityType,
          name: row.name,
          jsonData: row.jsonData,
          filePath: row.filePath,
          contentHash: row.contentHash,
        })),
      });
      if (resolution.status === 'no_cache') {
        recordTrashSkips(sourceHydration.selectedQualityProfiles, `TRaSH source "${source.name}" has no cached data.`);
        continue;
      }
      if (resolution.status === 'transform_failed') {
        recordTrashSkips(
          sourceHydration.selectedQualityProfiles,
          `TRaSH source "${source.name}" could not be processed.`
        );
        continue;
      }

      for (const profileName of resolution.missingProfileNames) {
        recordTrashSkips([profileName], `TRaSH quality profile "${profileName}" was not found in its source.`);
      }

      const rawProfilesByName = new Map(
        resolution.parsed.entities.quality_profiles.map((profile) => [profile.name, profile])
      );
      const selectedProfiles: ProfileSyncData[] = [];
      const selectedFormatNames = new Set<string>();
      for (const profileName of resolution.resolvedProfileNames) {
        const portable = resolution.portableProfilesByName.get(profileName);
        if (!portable) {
          continue;
        }

        const rawProfile = rawProfilesByName.get(profileName);
        const pcdProfile = this.mapTrashPortableQualityProfileToPcd(portable, rawProfile?.upgrade_allowed ?? true);
        const referencedFormatNames = pcdProfile.customFormats.map((format) => format.formatName);
        for (const formatName of referencedFormatNames) {
          selectedFormatNames.add(formatName);
        }

        selectedProfiles.push({
          pcdProfile,
          referencedFormatNames,
        });
      }

      if (selectedProfiles.length === 0) {
        continue;
      }

      const customFormats = new Map<string, PcdCustomFormat>();
      for (const formatName of selectedFormatNames) {
        const portableFormat = resolution.portableFormatsByName.get(formatName);
        if (!portableFormat) {
          continue;
        }

        customFormats.set(formatName, this.mapTrashPortableCustomFormatToPcd(portableFormat));
      }

      pending.push({
        sourceKind: 'trash',
        sourceLabel: source.name,
        // Keep TRaSH namespaces disjoint from DB namespaces while still using strip-compatible chars.
        databaseId: -source.id,
        profiles: selectedProfiles,
        customFormats,
        pcdFormatIdMap: new Map(),
      });
    }

    // Persisted per-(instance, source) namespace: `allocate` for real syncs, read-only
    // `predict` for previews. Cleanup reads the same rows.
    const { plan, blockedSourceIds } = await planTrashNamespaces(this.instanceId, resolutions, trashNamespaceMode, () =>
      this.hasPriorTrashSync()
    );
    if (blockedSourceIds.length > 0) {
      const blockedNames = resolutions
        .filter((resolution) => resolution.source && blockedSourceIds.includes(resolution.source.id))
        .map((resolution) => `"${resolution.source!.name}"`)
        .join(', ');
      const reason =
        `TRaSH sync blocked: source(s) ${blockedNames} could not be resolved. Re-pull or disable them ` +
        'so TRaSH namespaces can be assigned safely.';
      for (const batch of pending) {
        recordTrashSkips(
          batch.profiles.map((profile) => profile.pcdProfile.name),
          reason
        );
      }
      this.recordPreviewEvidence('qualityProfiles', 'pcd', 'trashSourceMaterial', sourceInputs);
      return [];
    }

    const batches: DatabaseSyncBatch[] = [];
    for (const batch of pending) {
      const trashNamespace = plan.get(-batch.databaseId);
      if (!trashNamespace) {
        throw new Error(`TRaSH source "${batch.sourceLabel}" has no planned namespace`);
      }
      batches.push({ ...batch, suffix: getTrashGuideNamespaceSuffix(trashNamespace.index), trashNamespace });
    }

    this.recordPreviewEvidence('qualityProfiles', 'pcd', 'trashSourceMaterial', sourceInputs);

    return batches;
  }
}
