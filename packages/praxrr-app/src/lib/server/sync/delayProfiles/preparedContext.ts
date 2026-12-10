/**
 * Delay profile syncer types
 */

import type { ArrDelayProfile } from '#arr/types.ts';
import type { SyncPreviewPreparedExecutionContext } from '../preview/types.ts';
import type { SyncArrType } from '../mappings.ts';

export type DelayProfileTargetResolution =
  | {
      arrType: 'radarr' | 'sonarr';
      strategy: 'fixed-default-id';
      requestedId: 1;
      selectedId: number;
    }
  | {
      arrType: 'lidarr';
      strategy: 'untagged-lowest-order';
      selectedId: number;
      candidates: Array<{
        id: number;
        order: number;
        tags: number[];
      }>;
    }
  | {
      arrType: 'lidarr';
      strategy: 'fixed-default-id-fallback';
      requestedId: 1;
      selectedId: number;
      candidates: [];
    };

export interface ResolvedDelayProfileTarget {
  profile: ArrDelayProfile;
  resolution: DelayProfileTargetResolution;
}

export interface DelayProfilePreparedExecutionContext extends SyncPreviewPreparedExecutionContext {
  readonly section: 'delayProfiles';
  readonly config: {
    readonly databaseId: number;
    readonly profileName: string;
  };
  readonly desired: ArrDelayProfile;
  readonly materialPlan: {
    readonly arrType: SyncArrType;
    readonly profileName: string;
    readonly targetProfileId: number;
    readonly targetResolution: DelayProfileTargetResolution;
  };
  readonly currentGuards: {
    readonly targetProfile: ArrDelayProfile;
    readonly targetResolution: DelayProfileTargetResolution;
  };
}
