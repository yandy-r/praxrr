/**
 * Plan and execute prunes of ledger-owned Lidarr metadata profiles.
 *
 * Metadata profiles exist only in Lidarr: the in-use check and the delete both take the concrete
 * `LidarrClient`, so no other Arr app can reach this path. The rules match quality profile pruning:
 * a row is a candidate only when the live profile with the recorded id still carries the recorded
 * name and is no longer selected, a profile Lidarr still uses is kept, and deletes run only from a
 * reviewed plan.
 */

import { LidarrClient } from '#arr/clients/lidarr.ts';
import type { LidarrMetadataProfile } from '#arr/types.ts';
import { HttpError } from '#http/types.ts';
import { type ArrManagedEntity, arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { logger } from '#logger/logger.ts';
import { getNamespaceSuffix } from '../namespace.ts';
import { diffEntityCollection } from '../preview/sectionDiffs.ts';
import type { BlockedPrune, EntityChange } from '../preview/types.ts';
import { sanitizeArrWriteError } from '../sanitizeArrWriteError.ts';
import type { SyncEntityOutcome } from '../types.ts';
import { collectProfileIds } from './profileIds.ts';

/** One ledger-owned metadata profile scheduled for deletion on reviewed apply. */
export interface MetadataProfilePruneItem {
  readonly remoteId: number;
  readonly arrName: string;
  readonly pcdName: string;
}

export interface MetadataProfilePrunePlan {
  readonly prunes: readonly MetadataProfilePruneItem[];
  readonly blocked: readonly BlockedPrune[];
  /** Delete rows for every candidate: `managed` when planned, unmarked when blocked. */
  readonly removedProfiles: readonly EntityChange[];
}

export const METADATA_PROFILE_IN_USE_REASON =
  'Metadata profile is still used by artists or other settings in the Arr instance';
export const METADATA_PROFILE_IN_USE_UNVERIFIED_REASON = 'Could not verify that the metadata profile is unused';

/**
 * Metadata profile ids Lidarr still uses: artists, import lists and root-folder defaults, the same
 * references Lidarr checks before it refuses a delete. Null when any of them cannot be read.
 */
export async function loadInUseMetadataProfileIds(client: LidarrClient): Promise<Set<number> | null> {
  try {
    const [artists, importLists, rootFolders] = await Promise.all([
      client.getArtists(),
      client.getImportLists(),
      client.getRootFolders(),
    ]);
    return collectProfileIds(
      [
        ...[...artists, ...importLists].map((item) => item.metadataProfileId),
        ...rootFolders.map((folder) => folder.defaultMetadataProfileId),
      ],
      'metadata'
    );
  } catch (error) {
    void logger.warn('Failed to load in-use metadata profile ids; blocking metadata profile prunes', {
      source: 'Sync:Ownership',
      meta: { arrType: 'lidarr', error: error instanceof Error ? error.message : String(error) },
    });
    return null;
  }
}

interface PlanMetadataProfilePrunesInput {
  readonly client: LidarrClient;
  readonly instanceId: number;
  /** Only reviewed previews verify use; every other preview keeps its candidates as unverified. */
  readonly reviewed: boolean;
  readonly ledger: readonly ArrManagedEntity[];
  /** Suffixed name this preview writes, or null when no profile is selected. */
  readonly desiredName: string | null;
  readonly liveProfiles: readonly LidarrMetadataProfile[];
}

const NO_PRUNES: MetadataProfilePrunePlan = { prunes: [], blocked: [], removedProfiles: [] };

/** Read-only: never writes the ledger or Lidarr. */
export async function planMetadataProfilePrunes(
  input: PlanMetadataProfilePrunesInput
): Promise<MetadataProfilePrunePlan> {
  if (input.ledger.length === 0) return NO_PRUNES;

  const keptNames = new Set<string>();
  if (input.desiredName !== null) keptNames.add(input.desiredName);
  // A preview can run on an unsaved selection; the saved one is still what the next sync writes.
  const savedName = getSavedProfileArrName(input.instanceId);
  if (savedName !== null) keptNames.add(savedName);

  const liveById = new Map(input.liveProfiles.map((profile) => [profile.id, profile]));
  const candidates = input.ledger.filter(
    (row) =>
      row.entityType === 'metadataProfile' &&
      liveById.get(row.remoteId)?.name === row.arrName &&
      !keptNames.has(row.arrName)
  );
  if (candidates.length === 0) return NO_PRUNES;

  const inUseIds = input.reviewed ? await loadInUseMetadataProfileIds(input.client) : null;
  const prunes: MetadataProfilePruneItem[] = [];
  const blocked: BlockedPrune[] = [];
  for (const { remoteId, arrName, pcdName } of candidates) {
    if (inUseIds !== null && !inUseIds.has(remoteId)) {
      prunes.push({ remoteId, arrName, pcdName });
      continue;
    }
    blocked.push({
      entityType: 'metadataProfile',
      remoteId,
      name: arrName,
      reason: inUseIds === null ? METADATA_PROFILE_IN_USE_UNVERIFIED_REASON : METADATA_PROFILE_IN_USE_REASON,
    });
  }

  const prunedIds = new Set(prunes.map((item) => item.remoteId));
  const removedProfiles = diffEntityCollection({
    entityType: 'metadataProfile',
    desiredEntities: [],
    currentEntities: candidates.map((row) => ({ id: row.remoteId, name: row.arrName })),
    desiredName: (entity: { name: string }) => entity.name,
    currentName: (entity) => entity.name,
    currentRemoteId: (entity) => entity.id,
  }).map((change) =>
    change.remoteId !== null && prunedIds.has(change.remoteId) ? { ...change, managed: true } : change
  );

  return { prunes, blocked, removedProfiles };
}

function getSavedProfileArrName(instanceId: number): string | null {
  const saved = arrSyncQueries.getMetadataProfilesSync(instanceId);
  if (saved.databaseId === null || saved.profileName === null) return null;
  const namespaceIndex = arrNamespaceQueries.get(instanceId, saved.databaseId);
  return namespaceIndex === null ? null : saved.profileName + getNamespaceSuffix(namespaceIndex);
}

/**
 * Delete the reviewed metadata profiles. Throws before any DELETE when an item does not match its
 * reviewed guard, then re-reads each profile right before deleting it. A 404 counts as deleted;
 * skips and failures keep the ledger row for the next run.
 */
export async function executeMetadataProfilePrunes(
  client: LidarrClient,
  instanceId: number,
  items: readonly MetadataProfilePruneItem[],
  guards: readonly { readonly id: number; readonly name: string }[]
): Promise<SyncEntityOutcome[]> {
  const guardNames = new Map(guards.map((guard) => [guard.id, guard.name]));
  for (const item of items) {
    if (guardNames.get(item.remoteId) !== item.arrName) {
      throw new Error(`Prune guard mismatch for metadataProfile "${item.arrName}" (id=${item.remoteId})`);
    }
  }

  const outcomes: SyncEntityOutcome[] = [];
  for (const item of items) {
    try {
      const live = await client.getMetadataProfile(item.remoteId);
      if (live.name !== item.arrName) {
        outcomes.push(metadataPruneOutcome(item, 'skipped', 'Arr entity changed since review; not deleted'));
        continue;
      }
      await client.deleteMetadataProfile(item.remoteId);
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 404)) {
        const sanitized = sanitizeArrWriteError(error);
        void logger.error(`Failed to prune metadataProfile "${item.pcdName}"`, {
          source: 'Sync:Ownership',
          meta: {
            instanceId,
            entityType: 'metadataProfile',
            remoteId: item.remoteId,
            ...sanitized.protectedDetails,
          },
        });
        outcomes.push(metadataPruneOutcome(item, 'failed', sanitized.reason));
        continue;
      }
    }
    dropLedgerRow(instanceId, item);
    outcomes.push(metadataPruneOutcome(item, 'success', null));
  }
  return outcomes;
}

/** The profile is gone either way, and a leftover row matches no live profile, so a failure is only logged. */
function dropLedgerRow(instanceId: number, item: MetadataProfilePruneItem): void {
  try {
    arrManagedEntitiesQueries.deleteConfirmed(instanceId, 'metadataProfile', item.remoteId);
  } catch (error) {
    void logger.error('Failed to remove a deleted metadata profile from the ownership ledger', {
      source: 'Sync:Ownership',
      meta: { instanceId, remoteId: item.remoteId, error: error instanceof Error ? error.message : String(error) },
    });
  }
}

export function metadataPruneOutcome(
  item: MetadataProfilePruneItem,
  status: 'success' | 'failed' | 'skipped',
  reason: string | null
): SyncEntityOutcome {
  return {
    section: 'metadataProfiles',
    arrType: 'lidarr',
    entityType: 'metadataProfile',
    name: item.pcdName,
    action: 'delete',
    status,
    remoteId: String(item.remoteId),
    reason,
  };
}
