/**
 * Quality profile write layer: direct and prepared (reviewed) profile writes plus
 * reviewed prune.
 */

import type { SyncResult } from '../base.ts';
import type { SyncEntityOutcome } from '../types.ts';
import { sanitizeArrWriteError } from '../sanitizeArrWriteError.ts';
import { classifySyncFailure } from '../syncHistoryFailure.ts';
import { logger } from '$logger/logger.ts';
import { recordConfirmedWrite } from '../ownership/record.ts';
import { executePrunes } from '../ownership/executePrunes.ts';
import { isSyncHistoryEnabled } from '../syncHistory/record.ts';
import { isPluginsEnabled, pluginHost } from '$server/plugins/index.ts';
import { buildCapabilityInput } from '$server/plugins/hostContext.ts';
import { getTrashGuideNamespaceSuffix } from '../namespace.ts';
import { confirmTrashNamespace } from '../trashSourceProfiles.ts';
import { writeCustomFormatPayload } from '../customFormats/syncer.ts';
import type {
  ProfileSyncData,
  SyncedProfileSummary,
  PreparedQualityProfileWrite,
  QualityProfilePayloadWriteResult,
  QualityProfilesPreparedExecutionContext,
} from './syncerTypes.ts';
import { QualityProfileFetchSyncer } from './syncerFetch.ts';

export abstract class QualityProfileWriteSyncer extends QualityProfileFetchSyncer {
  /** Execute a reviewed plan without resolving config, PCD entities, mappings, or live Arr state again. */
  protected async syncPreparedQualityProfiles(
    context: Readonly<QualityProfilesPreparedExecutionContext>
  ): Promise<SyncResult> {
    const outcomes: SyncEntityOutcome[] = [];
    const failedProfiles = new Set<string>();
    let syncedProfiles = 0;

    try {
      await logger.info(`Starting reviewed quality profile sync for "${this.instanceName}"`, {
        source: 'Sync:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          instanceType: this.instanceType,
        },
      });

      const expectedBatchOrder = context.desired.batches.map(
        (batch) => `${batch.sourceKind}:${batch.databaseId}:${batch.sourceLabel}:${batch.suffix}`
      );
      if (
        expectedBatchOrder.length !== context.materialPlan.batchOrder.length ||
        expectedBatchOrder.some((identity, index) => identity !== context.materialPlan.batchOrder[index])
      ) {
        throw new Error('Reviewed quality profile batch order does not match its material plan');
      }

      // Validate plan-unique synthetic ids before any DB or Arr write so a malformed plan fails
      // with nothing persisted.
      const plannedSyntheticIds = new Set<number>();
      for (const batch of context.desired.batches) {
        for (const { payload } of batch.customFormats) {
          if (typeof payload.id !== 'number' || payload.id >= 0) continue;
          if (plannedSyntheticIds.has(payload.id)) {
            throw new Error(`Reviewed quality profile plan reuses synthetic custom format id ${payload.id}`);
          }
          plannedSyntheticIds.add(payload.id);
        }
      }

      // Persist reviewed TRaSH namespaces (in batch order) before any Arr write; a namespace that
      // changed since review fails the whole run instead of writing under the wrong suffix.
      for (const batch of context.desired.batches) {
        if (batch.sourceKind !== 'trash') continue;
        if (!batch.trashNamespace || batch.suffix !== getTrashGuideNamespaceSuffix(batch.trashNamespace.index)) {
          throw new Error(`Reviewed TRaSH batch "${batch.sourceLabel}" has no verifiable namespace`);
        }
        confirmTrashNamespace(this.instanceId, batch.trashNamespace);
      }

      const guardedCustomFormatIds = new Map(
        context.currentGuards.customFormats
          .filter((format) => typeof format.id === 'number')
          .map((format) => [format.name, format.id!])
      );
      const guardedProfileIds = new Map(
        context.currentGuards.qualityProfiles
          .filter((profile) => typeof profile.id === 'number')
          .map((profile) => [profile.name, profile.id!])
      );

      // Reviewed formatItems carry planned ids: real Arr ids (kept as is) or plan-unique synthetic
      // ids for CFs created here. Their names mix bare PCD names (explicit scores) and Arr names
      // (zero-score filler), so a name can resolve to a different CF; resolve by planned id only
      // (#343).
      const createdFormatIds = new Map<number, number>();
      for (const batch of context.desired.batches) {
        for (const prepared of batch.customFormats) {
          const payload = structuredClone(prepared.payload);
          const plannedId = payload.id;
          const isUpdate = typeof plannedId === 'number' && plannedId >= 0;
          const guardedId = guardedCustomFormatIds.get(payload.name);
          if ((isUpdate && guardedId !== plannedId) || (!isUpdate && guardedId !== undefined)) {
            throw new Error(`Reviewed current-value guard mismatch for custom format "${payload.name}"`);
          }

          if (!isUpdate) delete payload.id;
          const write = await writeCustomFormatPayload(this.client, this.instanceId, this.instanceType, {
            pcdName: prepared.pcdName,
            payload,
          });
          outcomes.push(write.outcome);
          recordConfirmedWrite(this.instanceId, write.outcome, {
            sourceKind: batch.sourceKind,
            databaseId: batch.databaseId,
            arrName: payload.name,
          });
          if (typeof plannedId === 'number' && plannedId < 0 && write.remoteId !== null) {
            createdFormatIds.set(plannedId, write.remoteId);
          }
        }
      }

      for (const batch of context.desired.batches) {
        for (const prepared of batch.qualityProfiles) {
          const payload = structuredClone(prepared.payload);
          const guardedId = guardedProfileIds.get(payload.name);
          if (
            (prepared.remoteId !== null && guardedId !== prepared.remoteId) ||
            (prepared.remoteId === null && guardedId !== undefined)
          ) {
            throw new Error(`Reviewed current-value guard mismatch for quality profile "${payload.name}"`);
          }

          // A CF that was never created is absent from the Arr, so its zero-score fill entry is
          // dropped; a profile that actually scores it fails instead of sending a synthetic id.
          const unresolved = payload.formatItems.find(
            (item) => item.format < 0 && !createdFormatIds.has(item.format) && item.score !== 0
          );
          if (unresolved) {
            const reason = `Custom format "${unresolved.name}" was not created; cannot score it`;
            await logger.error(`Failed to sync quality profile "${prepared.pcdName}"`, {
              source: 'Sync:QualityProfiles',
              meta: { instanceId: this.instanceId, pcdName: prepared.pcdName, reason },
            });
            outcomes.push({
              section: 'qualityProfiles',
              arrType: this.instanceType,
              entityType: 'qualityProfile',
              name: prepared.pcdName,
              action: prepared.remoteId === null ? 'create' : 'update',
              status: 'failed',
              remoteId: prepared.remoteId === null ? null : String(prepared.remoteId),
              reason,
            });
            failedProfiles.add(prepared.pcdName);
            continue;
          }

          payload.formatItems = payload.formatItems.flatMap((item) => {
            if (item.format >= 0) return [item];
            const remoteId = createdFormatIds.get(item.format);
            return remoteId === undefined ? [] : [{ ...item, format: remoteId }];
          });
          const write = await this.writeQualityProfilePayload({
            pcdName: prepared.pcdName,
            payload,
            remoteId: prepared.remoteId,
          });
          outcomes.push(write.outcome);
          recordConfirmedWrite(this.instanceId, write.outcome, {
            sourceKind: batch.sourceKind,
            databaseId: batch.databaseId,
            arrName: payload.name,
          });
          if (write.summary) syncedProfiles += 1;
          else failedProfiles.add(prepared.pcdName);
        }
      }

      const pruneResult = await this.pruneReviewedEntities(context, outcomes, failedProfiles);
      const errors: string[] = [];
      if (failedProfiles.size > 0) errors.push(`Failed to sync ${failedProfiles.size} quality profile(s)`);
      if (pruneResult.failedDeletes > 0) {
        errors.push(`Failed to delete ${pruneResult.failedDeletes} managed entity(ies)`);
      }
      if (pruneResult.skippedDeletes > 0) {
        errors.push(pruneResult.skipReason ?? `Skipped ${pruneResult.skippedDeletes} reviewed deletion(s)`);
      }

      return errors.length > 0
        ? {
            success: false,
            itemsSynced: syncedProfiles,
            ...(failedProfiles.size > 0 ? { failedProfiles: [...failedProfiles] } : {}),
            error: errors.join('; '),
            outcomes,
          }
        : { success: true, itemsSynced: syncedProfiles, outcomes };
    } catch (error) {
      const failure = classifySyncFailure(error);
      await logger.error(`Failed reviewed quality profile sync for "${this.instanceName}"`, {
        source: 'Sync:QualityProfiles',
        meta: { instanceId: this.instanceId, ...failure.protectedDetails },
      });
      return {
        success: false,
        itemsSynced: syncedProfiles,
        error: failure.message,
        outcomes,
      };
    }
  }

  /** Reviewed deletes fail closed after any write failure and produce explicit outcomes. */
  protected async pruneReviewedEntities(
    context: Readonly<QualityProfilesPreparedExecutionContext>,
    outcomes: SyncEntityOutcome[],
    failedProfiles: ReadonlySet<string>
  ): Promise<{ failedDeletes: number; skippedDeletes: number; skipReason?: string }> {
    const prunes = context.materialPlan.prunes;
    if (prunes.length === 0) return { failedDeletes: 0, skippedDeletes: 0 };

    if (failedProfiles.size > 0 || outcomes.some((outcome) => outcome.status === 'failed')) {
      await logger.warn(`Skipping reviewed prunes for "${this.instanceName}": a write failed in this run`, {
        source: 'Sync:QualityProfiles',
        meta: { instanceId: this.instanceId, plannedPrunes: prunes.length },
      });
      const reason = `Skipped ${prunes.length} reviewed deletion(s) because a write failed`;
      for (const item of prunes) {
        outcomes.push({
          section: 'qualityProfiles',
          arrType: this.instanceType,
          entityType: item.entityType,
          name: item.pcdName,
          action: 'delete',
          status: 'skipped',
          remoteId: String(item.remoteId),
          reason,
        });
      }
      return { failedDeletes: 0, skippedDeletes: prunes.length, skipReason: reason };
    }

    if (!isSyncHistoryEnabled()) {
      await logger.warn('Reviewed deletions will have no sync history record because sync history is disabled', {
        source: 'Sync:QualityProfiles',
        meta: { instanceId: this.instanceId, plannedPrunes: prunes.length },
      });
    }
    const pruneOutcomes = await executePrunes(this.client, this.instanceId, this.instanceType, prunes, {
      customFormats: context.currentGuards.customFormats,
      qualityProfiles: context.currentGuards.qualityProfiles.map(({ id, name, formatItems }) => ({
        id,
        name,
        formatItems: Array.isArray(formatItems)
          ? formatItems.map((value: unknown) => {
              if (typeof value !== 'object' || value === null) throw new Error('Invalid reviewed format reference');
              const item = value as Record<string, unknown>;
              return {
                ...(typeof item.format === 'number' ? { format: item.format } : {}),
                ...(typeof item.name === 'string' ? { name: item.name } : {}),
                ...(typeof item.score === 'number' ? { score: item.score } : {}),
              };
            })
          : undefined,
      })),
    });
    outcomes.push(...pruneOutcomes);
    return {
      failedDeletes: pruneOutcomes.filter((outcome) => outcome.status === 'failed').length,
      skippedDeletes: pruneOutcomes.filter((outcome) => outcome.status === 'skipped').length,
    };
  }

  /**
   * Sync quality profiles for a single database batch.
   */
  protected async syncQualityProfiles(
    profiles: ProfileSyncData[],
    suffix: string,
    pcdFormatIdMap: Map<string, number>,
    allFormatIdMap: Map<string, number>,
    qualityMappings: Map<string, string>,
    existingMap: Map<string, number>,
    failedProfiles: Set<string>,
    outcomes: SyncEntityOutcome[],
    provenance: { readonly sourceKind: 'pcd' | 'trash'; readonly databaseId: number }
  ): Promise<SyncedProfileSummary[]> {
    const syncedProfiles: SyncedProfileSummary[] = [];

    for (const { pcdProfile } of profiles) {
      const arrProfile = this.buildQualityProfilePayload(
        pcdProfile,
        suffix,
        pcdFormatIdMap,
        allFormatIdMap,
        qualityMappings
      );
      const suffixedName = arrProfile.name;

      await logger.debug(`Compiled quality profile "${pcdProfile.name}" (suffixed)`, {
        source: 'Compile:QualityProfile',
        meta: {
          instanceId: this.instanceId,
          pcdName: pcdProfile.name,
          profile: arrProfile,
        },
      });

      if (isPluginsEnabled()) {
        try {
          await pluginHost.notifyObservers('config.profileCompiled.observe', () =>
            buildCapabilityInput('read:resolved-profile', { ...pcdProfile, arrType: this.instanceType })
          );
        } catch (error) {
          await logger.warn('config.profileCompiled.observe dispatch failed at call-site', {
            source: 'Plugins',
            meta: { instanceId: this.instanceId, pcdName: pcdProfile.name, error: String(error) },
          });
        }
      }

      const write = await this.writeQualityProfilePayload({
        pcdName: pcdProfile.name,
        payload: arrProfile,
        remoteId: existingMap.get(suffixedName) ?? null,
      });
      outcomes.push(write.outcome);
      recordConfirmedWrite(this.instanceId, write.outcome, { ...provenance, arrName: suffixedName });
      if (write.summary && write.remoteId !== null) {
        syncedProfiles.push(write.summary);
        existingMap.set(suffixedName, write.remoteId);
      } else {
        failedProfiles.add(pcdProfile.name);
      }
    }

    return syncedProfiles;
  }

  /** Write one already-materialized quality-profile payload without re-reading evidence. */
  protected async writeQualityProfilePayload(
    prepared: PreparedQualityProfileWrite
  ): Promise<QualityProfilePayloadWriteResult> {
    const payload = structuredClone(prepared.payload);
    const isUpdate = prepared.remoteId !== null;

    try {
      let remoteId: number;
      if (prepared.remoteId !== null) {
        payload.id = prepared.remoteId;
        remoteId = prepared.remoteId;
        await this.client.updateQualityProfile(remoteId, payload);
        await logger.debug(`Updated quality profile "${prepared.pcdName}"`, {
          source: 'Sync:QualityProfiles',
          meta: {
            instanceId: this.instanceId,
            profileId: remoteId,
            pcdName: prepared.pcdName,
            suffixedName: payload.name,
          },
        });
      } else {
        delete payload.id;
        const response = await this.client.createQualityProfile(payload);
        if (typeof response.id !== 'number' || !Number.isInteger(response.id) || response.id <= 0) {
          throw new Error(`Arr did not return an id for quality profile "${prepared.pcdName}"`);
        }
        remoteId = response.id;
        await logger.debug(`Created quality profile "${prepared.pcdName}"`, {
          source: 'Sync:QualityProfiles',
          meta: {
            instanceId: this.instanceId,
            profileId: remoteId,
            pcdName: prepared.pcdName,
            suffixedName: payload.name,
          },
        });
      }

      const formats = payload.formatItems
        .filter((format) => format.score !== 0)
        .map((format) => ({ name: format.name, score: format.score }));
      return {
        remoteId,
        summary: {
          name: prepared.pcdName,
          action: isUpdate ? 'updated' : 'created',
          language: payload.language?.name ?? 'N/A',
          cutoffFormatScore: payload.cutoffFormatScore,
          minFormatScore: payload.minFormatScore,
          formats,
        },
        outcome: {
          section: 'qualityProfiles',
          arrType: this.instanceType,
          entityType: 'qualityProfile',
          name: prepared.pcdName,
          action: isUpdate ? 'update' : 'create',
          status: 'success',
          remoteId: String(remoteId),
          reason: null,
        },
      };
    } catch (error) {
      const { reason, protectedDetails } = sanitizeArrWriteError(error);
      await logger.error(`Failed to sync quality profile "${prepared.pcdName}"`, {
        source: 'Sync:QualityProfiles',
        meta: {
          instanceId: this.instanceId,
          pcdName: prepared.pcdName,
          suffixedName: payload.name,
          request: payload,
          ...protectedDetails,
        },
      });
      return {
        remoteId: null,
        summary: null,
        outcome: {
          section: 'qualityProfiles',
          arrType: this.instanceType,
          entityType: 'qualityProfile',
          name: prepared.pcdName,
          action: isUpdate ? 'update' : 'create',
          status: 'failed',
          remoteId: prepared.remoteId === null ? null : String(prepared.remoteId),
          reason,
        },
      };
    }
  }
}
