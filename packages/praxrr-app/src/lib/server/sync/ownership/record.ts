/**
 * Ownership ledger writes from confirmed Arr outcomes.
 *
 * On the sync path only a confirmed `create` establishes ownership (users can also adopt entities
 * explicitly, see `adopt.ts`). A confirmed `update` merely refreshes an
 * already-recorded row, so a same-name foreign entity that Praxrr updated is never adopted.
 * Metadata profiles are recorded for Lidarr outcomes only.
 */

import { logger } from '#logger/logger.ts';
import {
  arrManagedEntitiesQueries,
  type ManagedEntityType,
  type ManagedSection,
} from '#db/queries/arrManagedEntities.ts';
import type { SyncEntityOutcome } from '../types.ts';

interface ManagedWriteProvenance {
  readonly sourceKind: 'pcd' | 'trash';
  /** PCD database id, or the (possibly negative) TRaSH batch id. Stored as its absolute value. */
  readonly databaseId: number;
  /** The suffixed name actually written to the Arr instance. */
  readonly arrName: string;
}

/** Ledger identity of an outcome, or null when its section, entity type or Arr app is not ledger-tracked. */
function resolveLedgerTarget(
  outcome: SyncEntityOutcome
): { section: ManagedSection; entityType: ManagedEntityType } | null {
  const { section, entityType, arrType } = outcome;
  if (section === 'qualityProfiles' && (entityType === 'customFormat' || entityType === 'qualityProfile')) {
    return { section, entityType };
  }
  if (section === 'metadataProfiles' && entityType === 'metadataProfile' && arrType === 'lidarr') {
    return { section, entityType };
  }
  return null;
}

/** Record a confirmed CF, QP or Lidarr metadata profile write in the ownership ledger. Never throws. */
export function recordConfirmedWrite(
  instanceId: number,
  outcome: SyncEntityOutcome,
  provenance: ManagedWriteProvenance
): void {
  try {
    if (outcome.status !== 'success') return;
    const target = resolveLedgerTarget(outcome);
    if (!target) return;
    if (outcome.action !== 'create' && outcome.action !== 'update') return;

    const remoteId = outcome.remoteId === null ? NaN : Number(outcome.remoteId);
    if (!Number.isInteger(remoteId) || remoteId <= 0) return;

    const databaseId = Math.abs(provenance.databaseId);
    if (!Number.isInteger(databaseId) || databaseId <= 0) return;

    const { section, entityType } = target;
    const at = new Date().toISOString();

    if (outcome.action === 'create') {
      arrManagedEntitiesQueries.recordCreated({
        instanceId,
        section,
        entityType,
        remoteId,
        arrName: provenance.arrName,
        pcdName: outcome.name,
        databaseId,
        sourceKind: provenance.sourceKind,
        at,
      });
    } else {
      arrManagedEntitiesQueries.touchUpdated(instanceId, entityType, remoteId, provenance.arrName, outcome.name, at);
    }
  } catch (error) {
    void logger.error('Failed to record ownership ledger entry', {
      source: 'Sync:Ownership',
      meta: {
        instanceId,
        entityType: outcome.entityType,
        name: outcome.name,
        error: error instanceof Error ? error.message : String(error),
      },
    });
  }
}
