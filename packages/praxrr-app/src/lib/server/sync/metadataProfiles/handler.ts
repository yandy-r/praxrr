/**
 * Metadata profiles section handler
 */

import { arrSyncQueries } from '#db/queries/arrSync.ts';
import type { BaseArrClient } from '#arr/base.ts';
import type { ArrInstance } from '#db/queries/arrInstances.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import { MetadataProfileSyncer } from './syncer.ts';
import { registerSection, type SectionHandler } from '../registry.ts';

export const metadataProfilesHandler: SectionHandler = {
  type: 'metadataProfiles',

  setNextRunAt(instanceId: number, nextRunAt: string | null): void {
    arrSyncQueries.setMetadataProfilesNextRunAt(instanceId, nextRunAt);
  },

  claimSync(instanceId: number): boolean {
    return arrSyncQueries.claimMetadataProfilesSync(instanceId);
  },

  completeSync(instanceId: number): void {
    arrSyncQueries.completeMetadataProfilesSync(instanceId);
  },

  failSync(instanceId: number, error: string): void {
    arrSyncQueries.failMetadataProfilesSync(instanceId, error);
  },

  setStatusPending(instanceId: number): void {
    arrSyncQueries.setMetadataProfilesStatusPending(instanceId);
  },

  createSyncer(client: BaseArrClient, instance: ArrInstance) {
    return new MetadataProfileSyncer(client, instance.id, instance.name);
  },

  hasConfig(instanceId: number): boolean {
    const config = arrSyncQueries.getMetadataProfilesSync(instanceId);
    if (config.databaseId !== null && config.profileName !== null) {
      return true;
    }

    // Pruning: with the policy on, a ledger-owned profile can need removal after it was deselected, so
    // the section must still be reviewable. Unreviewed syncs with no selection remain no-ops.
    return (
      arrInstancesQueries.isPruneRemovedManagedEnabled(instanceId) &&
      arrManagedEntitiesQueries.listForSection(instanceId, 'metadataProfiles').length > 0
    );
  },
};

// Register on import
registerSection(metadataProfilesHandler);
