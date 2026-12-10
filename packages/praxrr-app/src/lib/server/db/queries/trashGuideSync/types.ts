import type { ArrType } from '#shared/pcd/types.ts';
import type { TrashGuideSourceArrType } from '#lib/server/trashguide/types.ts';

export type TrashGuideSyncTrigger = 'none' | 'manual' | 'on_pull' | 'on_change' | 'schedule';
export type TrashGuideSyncStatus = 'idle' | 'pending' | 'in_progress' | 'failed';
export type TrashGuideSyncSectionType =
  'qualityProfiles' | 'customFormats' | 'qualityDefinitions' | 'naming' | 'mediaManagement';

export class TrashGuideSyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrashGuideSyncValidationError';
  }
}

export type TrashGuideSyncScopeErrorCode = 'scope_not_found' | 'arr_type_mismatch';

export class TrashGuideSyncScopeError extends Error {
  readonly code: TrashGuideSyncScopeErrorCode;

  constructor(code: TrashGuideSyncScopeErrorCode, message: string) {
    super(message);
    this.name = 'TrashGuideSyncScopeError';
    this.code = code;
  }
}

export interface TrashGuideSyncConfigRow {
  instance_id: number;
  source_id: number;
  trigger: string;
  cron: string | null;
  next_run_at: string | null;
  sync_status: string;
  last_error: string | null;
  last_synced_at: string | null;
  should_sync: number;
  instance_type: string;
  source_arr_type: string;
}

export interface TrashGuideSyncSelectionRow {
  instance_id: number;
  source_id: number;
  section_type: string;
  item_name: string;
  instance_type: string;
  source_arr_type: string;
}

export interface TrashGuideSyncSourceRow {
  source_id: number;
  source_name: string;
  source_arr_type: string;
}

export interface ScopeCheckRow {
  instance_type: string;
  source_arr_type: string;
}

export interface TrashGuideSyncConfig {
  instanceId: number;
  sourceId: number;
  trigger: TrashGuideSyncTrigger;
  cron: string | null;
  nextRunAt: string | null;
  syncStatus: TrashGuideSyncStatus;
  lastError: string | null;
  lastSyncedAt: string | null;
  shouldSync: boolean;
  instanceType: ArrType;
  sourceArrType: TrashGuideSourceArrType;
}

export interface TrashGuideSyncSelection {
  instanceId: number;
  sourceId: number;
  sectionType: TrashGuideSyncSectionType;
  itemName: string;
}

export interface TrashGuideSyncSelectionInput {
  sectionType: TrashGuideSyncSectionType;
  itemName: string;
}

export interface TrashGuideSyncSourceHydration {
  sourceId: number;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType;
  config: TrashGuideSyncConfig | null;
  selections: TrashGuideSyncSelection[];
}

export interface TrashGuideSyncQualityProfileSourceHydration {
  sourceId: number;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType;
  config: TrashGuideSyncConfig | null;
  selectedQualityProfiles: string[];
}

export interface TrashGuideSyncConfigInput {
  instanceId: number;
  sourceId: number;
  trigger: TrashGuideSyncTrigger;
  cron?: string | null;
  nextRunAt?: string | null;
  syncStatus?: TrashGuideSyncStatus;
  lastError?: string | null;
  lastSyncedAt?: string | null;
  shouldSync?: boolean;
}

export interface TrashGuideSyncStateInput {
  instanceId: number;
  sourceId: number;
  trigger: TrashGuideSyncTrigger;
  cron?: string | null;
  nextRunAt?: string | null;
  syncStatus?: TrashGuideSyncStatus;
  lastError?: string | null;
  lastSyncedAt?: string | null;
  shouldSync?: boolean;
  selections: TrashGuideSyncSelectionInput[];
}
