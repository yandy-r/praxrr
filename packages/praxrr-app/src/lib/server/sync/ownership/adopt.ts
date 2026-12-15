/**
 * Explicit adoption of Arr entities that Praxrr created before the ownership ledger existed.
 *
 * A live entity is offered only when its exact name, invisible namespace suffix included, is one the
 * instance's current sync selections expect, and the ledger does not already hold it. Names without
 * a suffix are hand-made and never offered. Nothing here writes to the Arr instance: adoption only
 * adds ledger rows, for items the user picked and a fresh scan still offers.
 *
 * Metadata profiles are read through the concrete `LidarrClient`, so other Arr apps never reach them.
 */

import type { BaseArrClient } from '#arr/base.ts';
import { LidarrClient } from '#arr/clients/lidarr.ts';
import { db } from '#db/db.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import {
  arrManagedEntitiesQueries,
  type ManagedEntityType,
  type ManagedSourceKind,
} from '#db/queries/arrManagedEntities.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import { logger } from '#logger/logger.ts';
import type { SyncArrType } from '../mappings.ts';
import { getMetadataProfileFromCache } from '../metadataProfiles/helpers.ts';
import { getNamespaceSuffix, hasNamespaceSuffix } from '../namespace.ts';
import { type ExpectedProvenance, resolveExpectedArrConfig } from './expectedConfig.ts';

const SOURCE = 'Sync:Ownership';

/** Identity of one live entity, as the user saw it in the preview. */
export interface AdoptItem {
  readonly entityType: ManagedEntityType;
  readonly id: number;
  /** Full Arr name, namespace suffix included. */
  readonly name: string;
}

export interface AdoptCandidate extends AdoptItem {
  /** Name in the linked source, without the suffix. */
  readonly strippedName: string;
  readonly sourceKind: ManagedSourceKind;
  readonly databaseId: number;
  readonly sourceName: string;
}

export interface AdoptScanResult {
  readonly candidates: AdoptCandidate[];
}

export interface AdoptResult {
  readonly adopted: AdoptCandidate[];
  readonly skipped: { readonly item: AdoptItem; readonly reason: string }[];
}

/** Reason for a requested item that a fresh scan no longer offers. */
export const NOT_ADOPTABLE_REASON = 'No longer a candidate; not adopted';

/** List live entities the user may adopt. Read-only. */
export async function scanAdoptCandidates(client: BaseArrClient, instanceId: number): Promise<AdoptScanResult> {
  const instance = arrInstancesQueries.getById(instanceId);
  if (!instance) throw new Error(`Instance ${instanceId} not found`);

  const expected = await resolveExpectedArrConfig(instanceId, instance.type as SyncArrType);
  const [customFormats, qualityProfiles] = await Promise.all([client.getCustomFormats(), client.getQualityProfiles()]);

  const ledgerNames = new Map(
    arrManagedEntitiesQueries
      .listForInstance(instanceId)
      .map((row) => [itemKey(row.entityType, row.remoteId), row.arrName])
  );

  const candidates: AdoptCandidate[] = [];
  const collect = (
    entityType: ManagedEntityType,
    live: readonly { id?: number; name: string }[],
    provenanceByName: ReadonlyMap<string, ExpectedProvenance>
  ) => {
    for (const { id, name } of live) {
      if (id === undefined || !Number.isInteger(id) || id <= 0 || !hasNamespaceSuffix(name)) continue;
      const provenance = provenanceByName.get(name);
      if (!provenance || ledgerNames.get(itemKey(entityType, id)) === name) continue;
      candidates.push({
        entityType,
        id,
        name,
        strippedName: provenance.pcdName,
        sourceKind: provenance.sourceKind,
        databaseId: provenance.databaseId,
        sourceName: resolveSourceName(provenance),
      });
    }
  };

  collect('qualityProfile', qualityProfiles, expected.qualityProfileProvenance);
  collect('customFormat', customFormats, expected.customFormatProvenance);
  if (instance.type === 'lidarr' && client instanceof LidarrClient) {
    const metadataProvenance = await resolveMetadataProfileProvenance(instanceId);
    if (metadataProvenance.size > 0) {
      collect('metadataProfile', await client.getMetadataProfiles(), metadataProvenance);
    }
  }
  return { candidates };
}

/**
 * Adopt the requested items. Re-scans first, so only an item whose type, id and exact name still
 * match a candidate is written, with server-side provenance. All ledger rows commit together.
 */
export async function adoptEntities(
  client: BaseArrClient,
  instanceId: number,
  requested: readonly AdoptItem[]
): Promise<AdoptResult> {
  const { candidates } = await scanAdoptCandidates(client, instanceId);
  const candidatesByKey = new Map(candidates.map((item) => [itemKey(item.entityType, item.id), item]));

  const adopted: AdoptCandidate[] = [];
  const skipped: { item: AdoptItem; reason: string }[] = [];
  const seen = new Set<string>();
  for (const item of requested) {
    const key = itemKey(item.entityType, item.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const candidate = candidatesByKey.get(key);
    if (candidate?.name === item.name) adopted.push(candidate);
    else skipped.push({ item, reason: NOT_ADOPTABLE_REASON });
  }

  if (adopted.length > 0) {
    const at = new Date().toISOString();
    await db.transaction(() => {
      for (const item of adopted) {
        arrManagedEntitiesQueries.recordCreated({
          instanceId,
          section: item.entityType === 'metadataProfile' ? 'metadataProfiles' : 'qualityProfiles',
          entityType: item.entityType,
          remoteId: item.id,
          arrName: item.name,
          pcdName: item.strippedName,
          databaseId: item.databaseId,
          sourceKind: item.sourceKind,
          at,
        });
      }
    });
  }

  await logger.info('Adopted Arr entities into the ownership ledger', {
    source: SOURCE,
    meta: {
      instanceId,
      adopted: adopted.map(({ entityType, id, strippedName }) => ({ entityType, id, name: strippedName })),
      skipped: skipped.length,
    },
  });
  return { adopted, skipped };
}

/** The saved Lidarr metadata profile selection, when its source confirms it. */
async function resolveMetadataProfileProvenance(instanceId: number): Promise<Map<string, ExpectedProvenance>> {
  const provenance = new Map<string, ExpectedProvenance>();
  const { databaseId, profileName } = arrSyncQueries.getMetadataProfilesSync(instanceId);
  if (databaseId === null || profileName === null) return provenance;
  const namespaceIndex = arrNamespaceQueries.get(instanceId, databaseId);
  if (namespaceIndex === null) return provenance;
  const profile = await getMetadataProfileFromCache(databaseId, profileName);
  if (!profile) return provenance;
  provenance.set(profile.name + getNamespaceSuffix(namespaceIndex), {
    sourceKind: 'pcd',
    databaseId,
    pcdName: profile.name,
  });
  return provenance;
}

function resolveSourceName({ sourceKind, databaseId }: ExpectedProvenance): string {
  return sourceKind === 'trash'
    ? (trashGuideSourcesQueries.getById(databaseId)?.name ?? `TRaSH source ${databaseId}`)
    : (databaseInstancesQueries.getById(databaseId)?.name ?? `Database ${databaseId}`);
}

function itemKey(entityType: ManagedEntityType, id: number): string {
  return `${entityType}:${id}`;
}
