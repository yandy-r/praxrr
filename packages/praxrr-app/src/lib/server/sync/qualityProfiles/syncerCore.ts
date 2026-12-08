/**
 * Quality profile syncer core: instance type, sync config, quality mappings, TRaSH
 * portable mapping and payload builders shared by the fetch, write and preview layers.
 */

import { BaseSyncer } from '../base.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { getCache } from '#pcd/index.ts';
import type { SyncArrType } from '../mappings.ts';
import { getTrailingNamespaceSuffix, isTrashGuideNamespaceSuffix } from '../namespace.ts';
import type { PortableCustomFormat, PortableQualityProfile } from '#shared/pcd/portable.ts';
import type { PcdCustomFormat } from '../customFormats/transformer.ts';
import { getQualityApiMappings, type PcdQualityProfile, transformQualityProfileWithSuffix } from './transformer.ts';
import type { ArrQualityProfilePayload } from '#arr/types.ts';
import {
  type ProfileSyncData,
  type QualityProfilesPreviewConfig,
  type DatabaseSyncBatch,
  parseQualityProfilesPreviewConfig,
} from './syncerTypes.ts';

export abstract class QualityProfileSyncerCore extends BaseSyncer {
  protected instanceType: SyncArrType;

  constructor(
    client: ConstructorParameters<typeof BaseSyncer>[0],
    instanceId: number,
    instanceName: string,
    instanceType: SyncArrType
  ) {
    super(client, instanceId, instanceName);
    this.instanceType = instanceType;
  }

  /**
   * Whether this Arr already holds TRaSH-suffixed items, i.e. TRaSH profiles were synced here
   * under the pre-namespace positional scheme. The live Arr is the ground truth: the app DB has no
   * reliable record (TRaSH per-source `last_synced_at` is never written by the sync path, the QP
   * section `last_synced_at` is reset whenever selections are saved, and sync history is pruned by
   * retention and does not record TRaSH sources). Only consulted when the instance has no
   * persisted TRaSH namespaces and some source is unresolved. An unreadable Arr counts as "yes",
   * which blocks TRaSH writes for the pass rather than risking a namespace collision.
   */
  protected async hasPriorTrashSync(): Promise<boolean> {
    try {
      const [profiles, formats] = await Promise.all([this.client.getQualityProfiles(), this.client.getCustomFormats()]);
      return [...profiles, ...formats].some((entity) =>
        isTrashGuideNamespaceSuffix(getTrailingNamespaceSuffix(entity.name))
      );
    } catch {
      return true;
    }
  }

  protected getQualityProfilesSyncConfig(): QualityProfilesPreviewConfig {
    if (this.hasPreviewConfig()) {
      const previewConfig = parseQualityProfilesPreviewConfig(this.getPreviewConfig());
      if (!previewConfig) {
        throw new Error('Invalid reviewed quality profile configuration');
      }
      return previewConfig;
    }

    return {
      selections: arrSyncQueries.getQualityProfilesSync(this.instanceId).selections,
    };
  }

  /**
   * Get quality API mappings from the first available database cache.
   * All databases should have the same quality mappings from the schema PCD.
   */
  protected async getQualityMappings(batches: DatabaseSyncBatch[]): Promise<Map<string, string>> {
    let hasPcdBatch = false;
    for (const batch of batches) {
      if (batch.sourceKind !== 'pcd' || batch.databaseId <= 0) {
        continue;
      }
      hasPcdBatch = true;

      const cache = getCache(batch.databaseId);
      if (cache) {
        return getQualityApiMappings(cache, this.instanceType);
      }
    }

    if (hasPcdBatch) {
      throw new Error('No PCD cache available for quality API mappings');
    }

    return new Map();
  }

  protected mapTrashPortableCustomFormatToPcd(format: PortableCustomFormat): PcdCustomFormat {
    return {
      id: 0,
      name: format.name,
      includeInRename: format.includeInRename,
      conditions: format.conditions.map((condition) => ({
        ...condition,
        arrType: condition.arrType && condition.arrType.length > 0 ? condition.arrType : 'all',
      })),
    };
  }

  protected mapTrashPortableQualityProfileToPcd(
    profile: PortableQualityProfile,
    upgradesAllowed: boolean
  ): PcdQualityProfile {
    return {
      id: 0,
      name: profile.name,
      upgradesAllowed,
      minimumCustomFormatScore: profile.minimumScore,
      upgradeUntilScore: profile.upgradeUntilScore,
      upgradeScoreIncrement: profile.upgradeScoreIncrement,
      qualities: profile.orderedItems.map((item, index) => ({
        type: item.type,
        referenceId: index + 1,
        name: item.name,
        position: item.position,
        enabled: item.enabled,
        upgradeUntil: item.upgradeUntil,
        members: item.members?.map((member, memberIndex) => ({
          id: memberIndex + 1,
          name: member.name,
        })),
      })),
      language: profile.language
        ? {
            id: 1,
            name: profile.language,
            type: 'simple',
          }
        : null,
      customFormats: profile.customFormatScores
        .filter((score) => score.arrType === this.instanceType || score.arrType === 'all')
        .map((score, index) => ({
          formatId: index + 1,
          formatName: score.customFormatName,
          score: score.score,
        })),
    };
  }

  protected buildQualityProfilesPayloads(
    profiles: ProfileSyncData[],
    suffix: string,
    pcdFormatIdMap: Map<string, number>,
    allFormatIdMap: Map<string, number>,
    qualityMappings: Map<string, string>
  ): ArrQualityProfilePayload[] {
    return profiles.map(({ pcdProfile }) =>
      transformQualityProfileWithSuffix(
        pcdProfile,
        this.instanceType,
        qualityMappings,
        pcdFormatIdMap,
        allFormatIdMap,
        suffix
      )
    );
  }

  protected buildQualityProfilePayload(
    profile: PcdQualityProfile,
    suffix: string,
    pcdFormatIdMap: Map<string, number>,
    allFormatIdMap: Map<string, number>,
    qualityMappings: Map<string, string>
  ): ArrQualityProfilePayload {
    return transformQualityProfileWithSuffix(
      profile,
      this.instanceType,
      qualityMappings,
      pcdFormatIdMap,
      allFormatIdMap,
      suffix
    );
  }
}
