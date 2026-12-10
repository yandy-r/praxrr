import { db } from '../../db.ts';
import type { ArrType } from '#shared/pcd/types.ts';
import { parseTrashGuideSourceArrType } from '#lib/server/trashguide/types.ts';
import { toSafeSyncErrorText } from '#sync/syncHistoryFailure.ts';
import {
  type ScopeCheckRow,
  type TrashGuideSyncConfig,
  type TrashGuideSyncConfigInput,
  type TrashGuideSyncConfigRow,
  TrashGuideSyncScopeError,
  type TrashGuideSyncSectionType,
  type TrashGuideSyncSelection,
  type TrashGuideSyncSelectionInput,
  type TrashGuideSyncSelectionRow,
  type TrashGuideSyncStatus,
  type TrashGuideSyncTrigger,
  TrashGuideSyncValidationError,
} from './types.ts';

const VALID_TRIGGERS: ReadonlySet<string> = new Set<TrashGuideSyncTrigger>([
  'none',
  'manual',
  'on_pull',
  'on_change',
  'schedule',
]);

const VALID_STATUSES: ReadonlySet<string> = new Set<TrashGuideSyncStatus>(['idle', 'pending', 'in_progress', 'failed']);

const VALID_SECTION_TYPES: ReadonlySet<string> = new Set<TrashGuideSyncSectionType>([
  'qualityProfiles',
  'customFormats',
  'qualityDefinitions',
  'naming',
  'mediaManagement',
]);

export function toDbBoolean(value: boolean): 0 | 1 {
  return value ? 1 : 0;
}

export function parseTrashGuideSyncTrigger(raw: string): TrashGuideSyncTrigger {
  if (VALID_TRIGGERS.has(raw)) {
    return raw as TrashGuideSyncTrigger;
  }

  throw new TrashGuideSyncValidationError(`Invalid TRaSH sync trigger: ${raw}`);
}

export function parseTrashGuideSyncStatus(raw: string): TrashGuideSyncStatus {
  if (VALID_STATUSES.has(raw)) {
    return raw as TrashGuideSyncStatus;
  }

  throw new TrashGuideSyncValidationError(`Invalid TRaSH sync status: ${raw}`);
}

export function parseTrashGuideSectionType(raw: string): TrashGuideSyncSectionType {
  if (VALID_SECTION_TYPES.has(raw)) {
    return raw as TrashGuideSyncSectionType;
  }

  throw new TrashGuideSyncValidationError(`Invalid TRaSH sync section type: ${raw}`);
}

export function parseInstanceArrType(raw: string): ArrType {
  if (raw === 'radarr' || raw === 'sonarr' || raw === 'lidarr' || raw === 'all') {
    return raw;
  }

  throw new TrashGuideSyncValidationError(`Invalid arr instance type: ${raw}`);
}

export function rowToConfig(row: TrashGuideSyncConfigRow): TrashGuideSyncConfig {
  return {
    instanceId: row.instance_id,
    sourceId: row.source_id,
    trigger: parseTrashGuideSyncTrigger(row.trigger),
    cron: row.cron,
    nextRunAt: row.next_run_at,
    syncStatus: parseTrashGuideSyncStatus(row.sync_status),
    lastError: toSafeSyncErrorText(row.last_error),
    lastSyncedAt: row.last_synced_at,
    shouldSync: row.should_sync === 1,
    instanceType: parseInstanceArrType(row.instance_type),
    sourceArrType: parseTrashGuideSourceArrType(row.source_arr_type),
  };
}

export function rowToSelection(row: TrashGuideSyncSelectionRow): TrashGuideSyncSelection {
  return {
    instanceId: row.instance_id,
    sourceId: row.source_id,
    sectionType: parseTrashGuideSectionType(row.section_type),
    itemName: row.item_name,
  };
}

export function assertScope(instanceId: number, sourceId: number): void {
  const scope = db.queryFirst<ScopeCheckRow>(
    `SELECT ai.type AS instance_type, s.arr_type AS source_arr_type
     FROM arr_instances ai
     JOIN trash_guide_sources s ON s.id = ?
     WHERE ai.id = ?`,
    sourceId,
    instanceId
  );

  if (!scope) {
    throw new TrashGuideSyncScopeError(
      'scope_not_found',
      `Failed to validate TRaSH sync scope for instanceId=${instanceId}, sourceId=${sourceId}`
    );
  }

  const sourceArrType = parseTrashGuideSourceArrType(scope.source_arr_type);
  const instanceType = parseInstanceArrType(scope.instance_type);

  if (instanceType !== sourceArrType) {
    throw new TrashGuideSyncScopeError(
      'arr_type_mismatch',
      `TRaSH source arr_type mismatch: source arr_type=${sourceArrType}, instance type=${instanceType}`
    );
  }
}

export function triggerPlaceholders(triggers: string[]): string {
  return triggers.map(() => '?').join(', ');
}

export function upsertConfig(input: TrashGuideSyncConfigInput): void {
  db.execute(
    `INSERT INTO trash_guide_sync_config (
       instance_id,
       source_id,
       trigger,
       cron,
       next_run_at,
       sync_status,
       last_error,
       last_synced_at,
       should_sync
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(instance_id, source_id)
     DO UPDATE SET
       trigger = excluded.trigger,
       cron = excluded.cron,
       next_run_at = excluded.next_run_at,
       sync_status = excluded.sync_status,
       last_error = excluded.last_error,
       last_synced_at = excluded.last_synced_at,
       should_sync = excluded.should_sync`,
    input.instanceId,
    input.sourceId,
    input.trigger,
    input.cron ?? null,
    input.nextRunAt ?? null,
    input.syncStatus ?? 'idle',
    input.lastError ?? null,
    input.lastSyncedAt ?? null,
    toDbBoolean(input.shouldSync ?? false)
  );
}

export function replaceSelections(
  instanceId: number,
  sourceId: number,
  selections: TrashGuideSyncSelectionInput[]
): void {
  db.execute('DELETE FROM trash_guide_sync_selections WHERE instance_id = ? AND source_id = ?', instanceId, sourceId);

  const seen = new Set<string>();
  for (const selection of selections) {
    if (!selection.itemName.trim()) {
      throw new TrashGuideSyncValidationError('TRaSH sync selection item_name is required');
    }

    const sectionType = parseTrashGuideSectionType(selection.sectionType);
    const key = `${sectionType}:${selection.itemName}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    db.execute(
      'INSERT INTO trash_guide_sync_selections (instance_id, source_id, section_type, item_name) VALUES (?, ?, ?, ?)',
      instanceId,
      sourceId,
      sectionType,
      selection.itemName
    );
  }
}
