/**
 * Metadata profile syncer types
 */

import type { LidarrMetadataProfile, LidarrMetadataProfileCreatePayload } from '#arr/types.ts';
import type { MetadataProfilePruneItem } from '../ownership/metadataProfilePrunes.ts';
import type { SyncPreviewPreparedExecutionContext } from '../preview/types.ts';

/** Reviewed write of the selected profile, plus any reviewed prunes. */
export interface MetadataProfileWriteExecutionContext extends SyncPreviewPreparedExecutionContext {
  readonly section: 'metadataProfiles';
  readonly config: {
    readonly databaseId: number;
    readonly profileName: string;
  };
  readonly desired: LidarrMetadataProfileCreatePayload;
  readonly materialPlan: {
    readonly arrType: 'lidarr';
    readonly sourceProfileName: string;
    readonly targetProfileName: string;
    readonly namespaceIndex: number;
    readonly schemaAvailable: boolean;
    readonly action: 'create' | 'update';
    readonly targetRemoteId: number | null;
    readonly prunes: readonly MetadataProfilePruneItem[];
  };
  readonly currentGuards: {
    readonly targetProfile: LidarrMetadataProfile | null;
    readonly managedProfiles: readonly LidarrMetadataProfile[];
  };
}

/** No profile is selected: nothing to write, only reviewed prunes. */
export interface MetadataProfilePruneExecutionContext extends SyncPreviewPreparedExecutionContext {
  readonly section: 'metadataProfiles';
  readonly config: {
    readonly databaseId: null;
    readonly profileName: null;
  };
  readonly desired: null;
  readonly materialPlan: {
    readonly arrType: 'lidarr';
    readonly prunes: readonly MetadataProfilePruneItem[];
  };
  readonly currentGuards: {
    readonly managedProfiles: readonly LidarrMetadataProfile[];
  };
}

export type MetadataProfilePreparedExecutionContext =
  MetadataProfileWriteExecutionContext | MetadataProfilePruneExecutionContext;
