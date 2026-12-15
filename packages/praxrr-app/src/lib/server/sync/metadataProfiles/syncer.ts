/**
 * Metadata profile syncer
 *
 * Syncs a single metadata profile from PCD to a Lidarr instance.
 */

import { BaseSyncer, type SyncResult } from '../base.ts';
import type { SyncEntityOutcome } from '../types.ts';
import { sanitizeArrWriteError } from '../sanitizeArrWriteError.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { type ArrManagedEntity, arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import type {
  LidarrMetadataProfile,
  LidarrMetadataProfileCreatePayload,
  LidarrMetadataProfileSchema,
} from '#arr/types.ts';
import { LidarrClient } from '#arr/clients/lidarr.ts';
import { getNamespaceSuffix } from '../namespace.ts';
import { logger } from '#logger/logger.ts';
import { diffSingletonEntity, METADATA_PROFILE_ARRAY_KEY_STRATEGIES } from '../preview/sectionDiffs.ts';
import { parseNamedProfilePreviewConfig } from '../preview/sectionConfigs.ts';
import { SyncPreviewSectionSkipped } from '../preview/sectionSkip.ts';
import type { MetadataProfilesPreview, SyncPreviewSectionResult } from '../preview/types.ts';
import { blockedPrunesField } from '../ownership/previewPrunes.ts';
import { recordConfirmedWrite } from '../ownership/record.ts';
import { type MetadataProfilePrunePlan, planMetadataProfilePrunes } from '../ownership/metadataProfilePrunes.ts';
import { applyReviewedPrunes } from './reviewedPrunes.ts';
import type {
  MetadataProfilePreparedExecutionContext,
  MetadataProfilePruneExecutionContext,
  MetadataProfileWriteExecutionContext,
} from './preparedContext.ts';
import { buildPayload, normalizeSchema } from './payload.ts';
import { findMatchingRemoteProfile, getMetadataProfileFromCache, readErrorDetails } from './helpers.ts';

function isPruneOnlyExecution(
  context: Readonly<MetadataProfilePreparedExecutionContext>
): context is Readonly<MetadataProfilePruneExecutionContext> {
  return context.desired === null;
}

/** Prune fields belong in the result only when there is something to show. */
function prunePreviewFields(
  plan: MetadataProfilePrunePlan
): Pick<MetadataProfilesPreview, 'removedProfiles' | 'blockedPrunes'> {
  return {
    ...(plan.removedProfiles.length > 0 ? { removedProfiles: plan.removedProfiles } : {}),
    ...blockedPrunesField(plan.blocked),
  };
}

export class MetadataProfileSyncer extends BaseSyncer {
  protected get syncType(): string {
    return 'metadata profile';
  }

  override async generatePreview(): Promise<Readonly<SyncPreviewSectionResult>> {
    const lidarrClient = this.getLidarrClient();
    const syncConfig = this.getMetadataProfilesSyncConfig();
    this.recordPreviewEvidence('metadataProfiles', 'arr', 'materialCapabilities', {
      arrType: 'lidarr',
      metadataProfilesSupported: true,
      schemaEndpoint: 'metadataprofile/schema',
    });
    this.recordPreviewEvidence('metadataProfiles', 'pcd', 'selectedConfig', {
      databaseId: syncConfig.databaseId,
      profileName: syncConfig.profileName,
    });

    // Read fresh for every preview so a policy change takes effect, and invalidates an open review.
    const pruneLedger = this.readPruneLedger();

    if (!syncConfig.databaseId || !syncConfig.profileName) {
      if (pruneLedger.length > 0) {
        return await this.generatePruneOnlyPreview(lidarrClient, pruneLedger);
      }
      await logger.debug('No metadata profile configured for preview', {
        source: 'Preview:MetadataProfile',
        meta: { instanceId: this.instanceId },
      });
      throw new SyncPreviewSectionSkipped(
        'metadataProfiles',
        'Metadata profile preview has no selected profile to compare'
      );
    }

    const profile = await getMetadataProfileFromCache(syncConfig.databaseId, syncConfig.profileName);
    if (!profile) {
      throw new Error(`Metadata profile "${syncConfig.profileName}" not found in PCD cache`);
    }

    const namespaceIndex = arrNamespaceQueries.getOrCreate(this.instanceId, syncConfig.databaseId);
    const namespaceSuffix = getNamespaceSuffix(namespaceIndex);
    const suffixedProfileName = `${profile.name}${namespaceSuffix}`;
    this.recordPreviewEvidence('metadataProfiles', 'pcd', 'selectedProfileSource', {
      databaseId: syncConfig.databaseId,
      table: 'lidarr_metadata_profiles',
      profile,
    });
    this.recordPreviewEvidence('metadataProfiles', 'pcd', 'namespace', {
      instanceId: this.instanceId,
      databaseId: syncConfig.databaseId,
      index: namespaceIndex,
      suffix: namespaceSuffix,
    });

    let metadataSchema: LidarrMetadataProfileSchema | null = null;
    try {
      metadataSchema = await lidarrClient.getMetadataProfileSchemaOrNull();
      if (!metadataSchema) {
        await logger.warn('Failed to load Lidarr metadata profile schema for preview; using local values', {
          source: 'Preview:MetadataProfile',
          meta: { instanceId: this.instanceId },
        });
      }
    } catch (error) {
      const { message, response } = readErrorDetails(error);
      await logger.warn('Failed to load Lidarr metadata profile schema for preview; using local values', {
        source: 'Preview:MetadataProfile',
        meta: {
          instanceId: this.instanceId,
          error: message,
          response,
        },
      });
    }

    const normalizedSchema = normalizeSchema(metadataSchema);
    this.recordPreviewEvidence('metadataProfiles', 'arr', 'metadataSchema', {
      available: metadataSchema !== null,
      value: metadataSchema,
    });

    const normalizedPayload = buildPayload(
      {
        ...profile,
        name: suffixedProfileName,
      },
      normalizedSchema
    );

    const remoteProfiles = await lidarrClient.getMetadataProfiles();
    const existingProfile = findMatchingRemoteProfile(suffixedProfileName, remoteProfiles);
    this.recordPreviewEvidence('metadataProfiles', 'arr', 'liveTargetProfile', existingProfile ?? null);
    this.recordPreviewEvidence('metadataProfiles', 'arr', 'targetIdentity', {
      name: suffixedProfileName,
      remoteId: existingProfile?.id ?? null,
      action: existingProfile ? 'update' : 'create',
    });
    const { plan: prunePlan, managedProfiles } = await this.planPrunes(
      lidarrClient,
      pruneLedger,
      suffixedProfileName,
      remoteProfiles
    );
    this.preparePreviewExecution({
      section: 'metadataProfiles',
      config: {
        databaseId: syncConfig.databaseId,
        profileName: syncConfig.profileName,
      },
      desired: normalizedPayload,
      materialPlan: {
        arrType: 'lidarr',
        sourceProfileName: profile.name,
        targetProfileName: suffixedProfileName,
        namespaceIndex,
        schemaAvailable: metadataSchema !== null,
        action: existingProfile ? 'update' : 'create',
        targetRemoteId: existingProfile?.id ?? null,
        prunes: prunePlan.prunes,
      },
      currentGuards: {
        targetProfile: existingProfile ?? null,
        managedProfiles,
      },
    } satisfies MetadataProfileWriteExecutionContext);

    const profileChange = diffSingletonEntity({
      entityType: 'metadataProfile',
      name: suffixedProfileName,
      desiredEntity: normalizedPayload as unknown as Record<string, unknown>,
      currentEntity: (existingProfile ?? null) as Record<string, unknown> | null,
      currentComparable: (entity) => ({
        name: (entity as unknown as LidarrMetadataProfile).name,
        primaryAlbumTypes: (entity as unknown as LidarrMetadataProfile).primaryAlbumTypes,
        secondaryAlbumTypes: (entity as unknown as LidarrMetadataProfile).secondaryAlbumTypes,
        releaseStatuses: (entity as unknown as LidarrMetadataProfile).releaseStatuses,
      }),
      desiredComparable: (entity) => ({
        name: (entity as unknown as LidarrMetadataProfileCreatePayload).name,
        primaryAlbumTypes: (entity as unknown as LidarrMetadataProfileCreatePayload).primaryAlbumTypes,
        secondaryAlbumTypes: (entity as unknown as LidarrMetadataProfileCreatePayload).secondaryAlbumTypes,
        releaseStatuses: (entity as unknown as LidarrMetadataProfileCreatePayload).releaseStatuses,
      }),
      currentRemoteId: (entity) => (entity as unknown as LidarrMetadataProfile).id,
      arrayKeyStrategies: METADATA_PROFILE_ARRAY_KEY_STRATEGIES,
    });

    const result: MetadataProfilesPreview = {
      section: 'metadataProfiles',
      profile: profileChange,
      ...prunePreviewFields(prunePlan),
    };

    return result;
  }

  /** The instance's ledger rows when the opt-in pruning policy is on, otherwise none. */
  private readPruneLedger(): ArrManagedEntity[] {
    const pruneEnabled = arrInstancesQueries.isPruneRemovedManagedEnabled(this.instanceId);
    this.recordPreviewEvidence('metadataProfiles', 'pcd', 'pruneEnabled', pruneEnabled);
    if (!pruneEnabled) return [];

    const ledger = arrManagedEntitiesQueries.listForSection(this.instanceId, 'metadataProfiles');
    // Timestamps change on every confirmed write; only identity fields bind the review.
    this.recordPreviewEvidence(
      'metadataProfiles',
      'pcd',
      'managedLedger',
      ledger.map(({ remoteId, arrName, pcdName, databaseId }) => ({ remoteId, arrName, pcdName, databaseId }))
    );
    return ledger;
  }

  private async planPrunes(
    lidarrClient: LidarrClient,
    ledger: readonly ArrManagedEntity[],
    desiredName: string | null,
    liveProfiles: readonly LidarrMetadataProfile[]
  ): Promise<{ plan: MetadataProfilePrunePlan; managedProfiles: LidarrMetadataProfile[] }> {
    const ledgerIds = new Set(ledger.map((row) => row.remoteId));
    const managedProfiles = liveProfiles.filter((profile) => ledgerIds.has(profile.id));
    if (ledger.length > 0) {
      this.recordPreviewEvidence('metadataProfiles', 'arr', 'managedProfiles', managedProfiles);
    }
    const plan = await planMetadataProfilePrunes({
      client: lidarrClient,
      instanceId: this.instanceId,
      reviewed: this.hasPreviewReviewRecorder(),
      ledger,
      desiredName,
      liveProfiles,
    });
    return { plan, managedProfiles };
  }

  /** Nothing is selected, but profiles Praxrr created may still need removal. */
  private async generatePruneOnlyPreview(
    lidarrClient: LidarrClient,
    ledger: readonly ArrManagedEntity[]
  ): Promise<MetadataProfilesPreview> {
    const { plan, managedProfiles } = await this.planPrunes(
      lidarrClient,
      ledger,
      null,
      await lidarrClient.getMetadataProfiles()
    );
    this.preparePreviewExecution({
      section: 'metadataProfiles',
      config: { databaseId: null, profileName: null },
      desired: null,
      materialPlan: { arrType: 'lidarr', prunes: plan.prunes },
      currentGuards: { managedProfiles },
    } satisfies MetadataProfilePruneExecutionContext);

    return { section: 'metadataProfiles', profile: null, ...prunePreviewFields(plan) };
  }

  override async sync(): Promise<SyncResult> {
    try {
      return await this.syncOnce();
    } finally {
      this.clearPreparedExecutionContext();
      this.clearPreviewConfig();
    }
  }

  private async syncOnce(): Promise<SyncResult> {
    const lidarrClient = this.getLidarrClient();
    const prepared = this.getPreparedMetadataProfileExecution();
    if (prepared && isPruneOnlyExecution(prepared)) {
      return await applyReviewedPrunes(lidarrClient, { id: this.instanceId, name: this.instanceName }, prepared, {
        success: true,
        itemsSynced: 0,
        outcomes: [],
      });
    }
    const syncConfig = prepared?.config ?? this.getMetadataProfilesSyncConfig();

    if (!syncConfig.databaseId || !syncConfig.profileName) {
      await logger.debug('No metadata profile configured for sync', {
        source: 'Sync:MetadataProfile',
        meta: { instanceId: this.instanceId },
      });
      return { success: true, itemsSynced: 0, outcomes: [] };
    }

    const profileName = syncConfig.profileName;
    // Metadata profiles are Lidarr-only (getLidarrClient() throws above for other arr types),
    // so the outcome arrType is explicitly 'lidarr' — never inferred from a sibling.
    const outcome = (
      status: SyncEntityOutcome['status'],
      action: SyncEntityOutcome['action'],
      remoteId: string | null,
      reason: string | null
    ): SyncEntityOutcome => ({
      section: 'metadataProfiles',
      arrType: 'lidarr',
      entityType: 'metadataProfile',
      name: profileName,
      action,
      status,
      remoteId,
      reason,
    });

    if (prepared) {
      const written = await this.writeMetadataProfile(
        lidarrClient,
        prepared.materialPlan.sourceProfileName,
        prepared.config.databaseId,
        structuredClone(prepared.desired),
        prepared.currentGuards.targetProfile,
        outcome
      );
      return await applyReviewedPrunes(
        lidarrClient,
        { id: this.instanceId, name: this.instanceName },
        prepared,
        written
      );
    }

    const profile = await getMetadataProfileFromCache(syncConfig.databaseId, profileName);
    if (!profile) {
      await logger.warn(`Metadata profile "${profileName}" not found in database ${syncConfig.databaseId}`, {
        source: 'Sync:MetadataProfile',
        meta: {
          instanceId: this.instanceId,
          databaseId: syncConfig.databaseId,
          profileName,
        },
      });
      // Source data unavailable (no Arr write attempted) → skipped, not a failure — consistent
      // with the other syncers' source-not-found handling.
      return {
        success: true,
        itemsSynced: 0,
        outcomes: [
          outcome('skipped', 'create', null, `Metadata profile "${profileName}" not found in its source database.`),
        ],
      };
    }

    const namespaceIndex = arrNamespaceQueries.getOrCreate(this.instanceId, syncConfig.databaseId);
    const namespaceSuffix = getNamespaceSuffix(namespaceIndex);
    const suffixedProfileName = `${profile.name}${namespaceSuffix}`;

    let metadataSchema: LidarrMetadataProfileSchema | null = null;
    try {
      metadataSchema = await lidarrClient.getMetadataProfileSchema();
      if (!metadataSchema) {
        metadataSchema = null;
      }
    } catch (error) {
      const { message, response } = readErrorDetails(error);
      await logger.warn('Failed to load Lidarr metadata profile schema; using local values', {
        source: 'Sync:MetadataProfile',
        meta: {
          instanceId: this.instanceId,
          error: message,
          response,
        },
      });
    }

    const normalizedSchema = normalizeSchema(metadataSchema);

    const normalizedPayload = buildPayload(
      {
        ...profile,
        name: suffixedProfileName,
      },
      normalizedSchema
    );

    const remoteProfiles = await lidarrClient.getMetadataProfiles();
    const existingProfile = findMatchingRemoteProfile(suffixedProfileName, remoteProfiles);
    return await this.writeMetadataProfile(
      lidarrClient,
      profile.name,
      syncConfig.databaseId,
      normalizedPayload,
      existingProfile ?? null,
      outcome
    );
  }

  private getMetadataProfilesSyncConfig(): {
    databaseId: number | null;
    profileName: string | null;
  } {
    if (this.hasPreviewConfig()) {
      const previewConfig = parseNamedProfilePreviewConfig(this.getPreviewConfig());
      if (!previewConfig) {
        throw new Error('Invalid reviewed metadata profile configuration');
      }
      return previewConfig;
    }

    return arrSyncQueries.getMetadataProfilesSync(this.instanceId);
  }

  private getPreparedMetadataProfileExecution(): Readonly<MetadataProfilePreparedExecutionContext> | null {
    const context = this.getPreparedExecutionContext<MetadataProfilePreparedExecutionContext>();
    if (!context) {
      return null;
    }

    if (
      context.section !== 'metadataProfiles' ||
      context.materialPlan.arrType !== 'lidarr' ||
      !Array.isArray(context.materialPlan.prunes) ||
      !Array.isArray(context.currentGuards.managedProfiles)
    ) {
      throw new TypeError('Invalid reviewed metadata profile execution context');
    }
    if (isPruneOnlyExecution(context)) {
      if (context.config.databaseId !== null || context.config.profileName !== null) {
        throw new TypeError('Invalid reviewed metadata profile execution context');
      }
      return context;
    }

    const target = context.currentGuards.targetProfile;
    const validTarget =
      context.materialPlan.action === 'create'
        ? target === null && context.materialPlan.targetRemoteId === null
        : target !== null &&
          target.id === context.materialPlan.targetRemoteId &&
          target.name === context.materialPlan.targetProfileName;
    if (
      context.config.databaseId <= 0 ||
      context.config.profileName.length === 0 ||
      context.materialPlan.sourceProfileName !== context.config.profileName ||
      context.materialPlan.namespaceIndex <= 0 ||
      typeof context.materialPlan.schemaAvailable !== 'boolean' ||
      context.desired.name !== context.materialPlan.targetProfileName ||
      !validTarget
    ) {
      throw new TypeError('Invalid reviewed metadata profile execution context');
    }

    return context;
  }

  private async writeMetadataProfile(
    lidarrClient: LidarrClient,
    sourceProfileName: string,
    sourceDatabaseId: number,
    desired: LidarrMetadataProfileCreatePayload,
    target: LidarrMetadataProfile | null,
    outcome: (
      status: SyncEntityOutcome['status'],
      action: SyncEntityOutcome['action'],
      remoteId: string | null,
      reason: string | null
    ) => SyncEntityOutcome
  ): Promise<SyncResult> {
    let writeOutcome: SyncEntityOutcome;
    try {
      if (target) {
        await lidarrClient.updateMetadataProfile(target.id, {
          ...desired,
          id: target.id,
        });

        await logger.info(`Updated metadata profile "${sourceProfileName}" on "${this.instanceName}"`, {
          source: 'Sync:MetadataProfile',
          meta: {
            instanceId: this.instanceId,
            remoteId: target.id,
          },
        });
        writeOutcome = outcome('success', 'update', String(target.id), null);
      } else {
        const created = await lidarrClient.createMetadataProfile(desired);

        await logger.info(`Created metadata profile "${sourceProfileName}" on "${this.instanceName}"`, {
          source: 'Sync:MetadataProfile',
          meta: {
            instanceId: this.instanceId,
            remoteName: desired.name,
            remoteId: created.id,
          },
        });
        writeOutcome = outcome('success', 'create', created.id != null ? String(created.id) : null, null);
      }
    } catch (error) {
      const { message: errorMsg, response } = readErrorDetails(error);
      const { reason } = sanitizeArrWriteError(error);
      await logger.error(`Failed to sync metadata profile "${sourceProfileName}"`, {
        source: 'Sync:MetadataProfile',
        meta: { instanceId: this.instanceId, error: errorMsg, response },
      });
      return {
        success: false,
        itemsSynced: 0,
        error: reason,
        outcomes: [outcome('failed', target ? 'update' : 'create', target ? String(target.id) : null, reason)],
      };
    }

    recordConfirmedWrite(this.instanceId, writeOutcome, {
      sourceKind: 'pcd',
      databaseId: sourceDatabaseId,
      arrName: desired.name,
    });
    return { success: true, itemsSynced: 1, outcomes: [writeOutcome] };
  }

  private getLidarrClient(): LidarrClient {
    if (!(this.client instanceof LidarrClient)) {
      throw new Error('Metadata profile sync is only supported for Lidarr instances');
    }

    return this.client;
  }
}
