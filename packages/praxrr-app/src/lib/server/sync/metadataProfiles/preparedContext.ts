/**
 * Metadata profile syncer types
 */

import type { LidarrMetadataProfile, LidarrMetadataProfileCreatePayload } from '#arr/types.ts';
import type { SyncPreviewPreparedExecutionContext } from '../preview/types.ts';

export interface MetadataProfilePreparedExecutionContext extends SyncPreviewPreparedExecutionContext {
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
  };
  readonly currentGuards: {
    readonly targetProfile: LidarrMetadataProfile | null;
  };
}
