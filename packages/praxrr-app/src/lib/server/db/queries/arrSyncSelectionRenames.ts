/**
 * Batch reads and renames of the media management and metadata profile names Arr sync selections
 * hold, for following renames that a recompile caused (see `#pcd/database/selectionRenames.ts`).
 *
 * Each Arr app has its own media management tables, so a selection is matched by the type of the
 * instance that holds it: a rename of `radarr_naming` "A" never touches a Sonarr instance that
 * selects a Sonarr naming config also called "A". Metadata profiles exist for Lidarr only.
 */

import { db } from '../db.ts';
import type { ArrType } from '#shared/pcd/types.ts';
import { MEDIA_MANAGEMENT_SECTION_CONFIG, type MediaManagementSection } from './arrSyncSelectionHelpers.ts';

interface SelectedNameRow {
  instance_id: number;
  name: string;
}

/**
 * Point each selection row (one per instance) at its new name. Every rename reads the original
 * names, so chains (A to B, B to C) and swaps keep selections apart.
 */
function renameRows(
  rows: readonly SelectedNameRow[],
  renames: ReadonlyMap<string, string>,
  update: (instanceId: number, newName: string) => void
): number {
  const renamed = rows.filter((row) => renames.has(row.name));
  if (renamed.length === 0) return 0;

  db.beginTransaction();
  try {
    for (const row of renamed) update(row.instance_id, renames.get(row.name)!);
    db.commit();
    return renamed.length;
  } catch (error) {
    db.rollback();
    throw error;
  }
}

function selectedMediaManagementRows(
  databaseId: number,
  section: MediaManagementSection,
  arrType: ArrType
): SelectedNameRow[] {
  const { nameColumn, databaseColumn } = MEDIA_MANAGEMENT_SECTION_CONFIG[section];
  return db.query<SelectedNameRow>(
    `SELECT asm.instance_id, asm.${nameColumn} AS name
		 FROM arr_sync_media_management asm
		 JOIN arr_instances ai ON ai.id = asm.instance_id
		 WHERE asm.${databaseColumn} = ? AND ai.type = ? AND asm.${nameColumn} IS NOT NULL
		 ORDER BY asm.instance_id`,
    databaseId,
    arrType
  );
}

function selectedMetadataProfileRows(databaseId: number): SelectedNameRow[] {
  return db.query<SelectedNameRow>(
    `SELECT amp.instance_id, amp.profile_name AS name
		 FROM arr_sync_metadata_profiles_config amp
		 JOIN arr_instances ai ON ai.id = amp.instance_id
		 WHERE amp.database_id = ? AND ai.type = 'lidarr' AND amp.profile_name IS NOT NULL
		 ORDER BY amp.instance_id`,
    databaseId
  );
}

function distinctNames(rows: readonly SelectedNameRow[]): string[] {
  return [...new Set(rows.map((row) => row.name))].sort();
}

export const arrSyncSelectionRenameQueries = {
  /** Distinct `section` config names that instances of `arrType` select from `databaseId`. */
  listSelectedMediaManagementNames(databaseId: number, section: MediaManagementSection, arrType: ArrType): string[] {
    return distinctNames(selectedMediaManagementRows(databaseId, section, arrType));
  },

  /** Apply several `section` renames of one database to the selections of `arrType` instances. */
  renameSelectedMediaManagement(
    databaseId: number,
    section: MediaManagementSection,
    arrType: ArrType,
    renames: ReadonlyMap<string, string>
  ): number {
    const { nameColumn } = MEDIA_MANAGEMENT_SECTION_CONFIG[section];
    return renameRows(selectedMediaManagementRows(databaseId, section, arrType), renames, (instanceId, newName) => {
      db.execute(`UPDATE arr_sync_media_management SET ${nameColumn} = ? WHERE instance_id = ?`, newName, instanceId);
    });
  },

  /** Distinct Lidarr metadata profile names any Lidarr instance selects from `databaseId`. */
  listSelectedMetadataProfileNames(databaseId: number): string[] {
    return distinctNames(selectedMetadataProfileRows(databaseId));
  },

  /** Apply several Lidarr metadata profile renames of one database at once. */
  renameSelectedMetadataProfiles(databaseId: number, renames: ReadonlyMap<string, string>): number {
    return renameRows(selectedMetadataProfileRows(databaseId), renames, (instanceId, newName) => {
      db.execute(
        'UPDATE arr_sync_metadata_profiles_config SET profile_name = ? WHERE instance_id = ?',
        newName,
        instanceId
      );
    });
  },
};
