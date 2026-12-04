/**
 * Shared types, constants and subsection-result helpers for the media management syncer.
 */

import type { SyncEntityOutcome } from '../types.ts';
import type { PCDCache } from '$pcd/index.ts';
import type { LidarrNamingRow, RadarrNamingRow, SonarrNamingRow } from '$shared/pcd/display.ts';
import type { ArrQualityDefinition } from '$arr/types.ts';
import type { MediaManagementPreviewConfig as MediaManagementSyncConfig } from '../preview/sectionConfigs.ts';
import type { SyncPreviewPreparedExecutionContext } from '../preview/types.ts';
import type { SyncArrType } from '../mappings.ts';

export const LIDARR_UNSUPPORTED_FIELD_REASON =
  'Field is not represented by the Lidarr API config payload and is skipped during sync';
export const LIDARR_NAMING_SOURCE_FIELD_REASON =
  'Some stored Lidarr naming fields do not map to current Lidarr API payload fields and are skipped';
export const LIDARR_QUALITY_SKIP_REASON =
  'Lidarr quality definition sync applies only to entries with Lidarr mappings and matching Lidarr definitions';

/**
 * Terminal result of a single media-management subsection write (issue #232). Replaces the
 * old bare `boolean` return, which conflated real errors, absent config, and unsupported-field
 * skips. `noop` = the subsection was never configured (no entity attempted → no outcome). The
 * other three each become exactly one {@link SyncEntityOutcome}.
 */
export type MediaSubStatus = 'success' | 'skipped' | 'failed' | 'noop';
export interface MediaSubsectionResult {
  status: MediaSubStatus;
  reason?: string;
  remoteId?: string | null;
}

export const subOk = (remoteId: string | null = null): MediaSubsectionResult => ({
  status: 'success',
  remoteId,
});
export const subSkip = (reason: string): MediaSubsectionResult => ({
  status: 'skipped',
  reason,
});
export const subFail = (reason: string): MediaSubsectionResult => ({
  status: 'failed',
  reason,
});
export const subNoop = (): MediaSubsectionResult => ({ status: 'noop' });

/** Read a singleton config's remote id defensively (media-management/naming configs are singletons). */
export function readConfigId(config: unknown): string | null {
  if (config && typeof config === 'object' && 'id' in config) {
    const id = (config as { id?: unknown }).id;
    if (typeof id === 'number') {
      return String(id);
    }
  }
  return null;
}

export type MediaManagementSourceKind = 'pcd' | 'trash';

export interface PreparedMediaManagementWrite {
  readonly name: string;
  readonly sourceKind: MediaManagementSourceKind;
  readonly payload: Record<string, unknown>;
  readonly remoteId: string | null;
}

export interface PreparedQualityDefinitionsWrite {
  readonly name: string;
  readonly sourceKind: MediaManagementSourceKind;
  readonly payload: readonly ArrQualityDefinition[];
  readonly matchedRemoteIds: readonly number[];
}

export interface MediaManagementPreparedExecutionContext extends SyncPreviewPreparedExecutionContext {
  readonly section: 'mediaManagement';
  readonly config: MediaManagementSyncConfig;
  readonly desired: {
    readonly mediaSettings: PreparedMediaManagementWrite | null;
    readonly naming: PreparedMediaManagementWrite | null;
    readonly qualityDefinitions: PreparedQualityDefinitionsWrite | null;
  };
  readonly materialPlan: {
    readonly arrType: SyncArrType;
    readonly subsectionOrder: readonly ['mediaSettings', 'naming', 'qualityDefinitions'];
    readonly selections: Readonly<Record<'mediaSettings' | 'naming' | 'qualityDefinitions', unknown>>;
    readonly capabilities: Readonly<Record<'mediaSettings' | 'naming' | 'qualityDefinitions', unknown>>;
  };
  readonly currentGuards: {
    readonly mediaSettings: Record<string, unknown> | null;
    readonly naming: Record<string, unknown> | null;
    readonly qualityDefinitions: readonly ArrQualityDefinition[];
  };
}

export interface MediaManagementReviewAccumulator {
  pcd: {
    selection: MediaManagementSyncConfig;
    mediaSettingsSource: unknown;
    namingSource: unknown;
    qualityDefinitionsSource: unknown;
    qualityApiMappings: readonly (readonly [string, string])[];
  };
  arr: {
    target: { arrType: SyncArrType };
    mediaSettingsCurrent: Record<string, unknown> | null;
    namingCurrent: Record<string, unknown> | null;
    qualityDefinitionsCurrent: readonly ArrQualityDefinition[];
  };
  desired: {
    mediaSettings: PreparedMediaManagementWrite | null;
    naming: PreparedMediaManagementWrite | null;
    qualityDefinitions: PreparedQualityDefinitionsWrite | null;
  };
  selections: Record<'mediaSettings' | 'naming' | 'qualityDefinitions', unknown>;
  capabilities: Record<'mediaSettings' | 'naming' | 'qualityDefinitions', unknown>;
}

export function createReviewAccumulator(
  syncConfig: MediaManagementSyncConfig,
  arrType: SyncArrType
): MediaManagementReviewAccumulator {
  return {
    pcd: {
      selection: structuredClone(syncConfig),
      mediaSettingsSource: null,
      namingSource: null,
      qualityDefinitionsSource: null,
      qualityApiMappings: [],
    },
    arr: {
      target: { arrType },
      mediaSettingsCurrent: null,
      namingCurrent: null,
      qualityDefinitionsCurrent: [],
    },
    desired: {
      mediaSettings: null,
      naming: null,
      qualityDefinitions: null,
    },
    selections: {
      mediaSettings: null,
      naming: null,
      qualityDefinitions: null,
    },
    capabilities: {
      mediaSettings: null,
      naming: null,
      qualityDefinitions: null,
    },
  };
}

export type NamingRow = RadarrNamingRow | SonarrNamingRow | LidarrNamingRow;

export interface NamingSource {
  getByName: (cache: PCDCache, configName: string) => Promise<NamingRow | null>;
  entityType: 'radarr_naming' | 'sonarr_naming' | 'lidarr_naming';
  toDesiredPayload: (naming: NamingRow) => Record<string, unknown>;
}

export const LIDARR_UNSUPPORTED_NAMING_SOURCE_FIELDS = ['artist_name'] as const;
