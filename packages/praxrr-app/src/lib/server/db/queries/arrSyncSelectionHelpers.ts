/**
 * Arr sync row types plus media management and metadata profile selection normalization,
 * validation and rename helpers.
 */

import { db } from '../db.ts';
import type { ArrType } from '$shared/pcd/types.ts';
import type { MediaManagementSyncData } from './arrSyncTypes.ts';

// Row types
export interface ProfileSelectionRow {
  instance_id: number;
  database_id: number;
  profile_name: string;
}

export interface ConfigRow {
  instance_id: number;
  trigger: string;
  cron: string | null;
  last_synced_at: string | null;
}

export interface ConfigStatusRow {
  trigger: string;
  cron: string | null;
  next_run_at: string | null;
  sync_status: string;
}

export interface DelayProfileConfigRow {
  instance_id: number;
  database_id: number | null;
  profile_name: string | null;
  trigger: string;
  cron: string | null;
  last_synced_at: string | null;
}

export interface MetadataProfileConfigRow {
  instance_id: number;
  database_id: number | null;
  profile_name: string | null;
  trigger: string;
  cron: string | null;
  next_run_at: string | null;
  sync_status: string;
  last_synced_at: string | null;
}

export interface MediaManagementRow {
  instance_id: number;
  naming_database_id: number | null;
  naming_config_name: string | null;
  quality_definitions_database_id: number | null;
  quality_definitions_config_name: string | null;
  media_settings_database_id: number | null;
  media_settings_config_name: string | null;
  trigger: string;
  cron: string | null;
  last_synced_at: string | null;
}

export type MediaManagementSection = 'naming' | 'qualityDefinitions' | 'mediaSettings';

export interface MediaManagementSectionConfig {
  nameColumn: string;
  databaseColumn: string;
  label: string;
}

export type MediaManagementRenameScope = {
  instanceId?: number;
  arrType?: ArrType;
  databaseId?: number;
};

export interface NormalizedMediaManagementSelection {
  databaseId: number | null;
  configName: string | null;
}

export const MEDIA_MANAGEMENT_SECTION_CONFIG: Record<MediaManagementSection, MediaManagementSectionConfig> = {
  naming: {
    nameColumn: 'naming_config_name',
    databaseColumn: 'naming_database_id',
    label: 'naming',
  },
  qualityDefinitions: {
    nameColumn: 'quality_definitions_config_name',
    databaseColumn: 'quality_definitions_database_id',
    label: 'qualityDefinitions',
  },
  mediaSettings: {
    nameColumn: 'media_settings_config_name',
    databaseColumn: 'media_settings_database_id',
    label: 'mediaSettings',
  },
};

export interface ArrSyncMediaManagementMatchRow {
  instance_id: number;
  instance_type: string;
  database_id: number | null;
}

export interface ArrSyncMetadataProfileMatchRow {
  instance_id: number;
  instance_type: string;
  database_id: number | null;
}

export type MetadataProfileRenameScope = {
  instanceId?: number;
  arrType?: ArrType;
  databaseId?: number;
};

export function normalizeSelectionConfigName(configName: string | null | undefined): string | null {
  if (configName === null || configName === undefined) {
    return null;
  }

  if (configName.trim().length === 0) {
    return null;
  }

  // Preserve the exact persisted config name for subsequent exact-match resolution.
  return configName;
}

export function normalizeMetadataProfileConfigName(configName: string | null | undefined): string | null {
  if (configName === null || configName === undefined) {
    return null;
  }

  if (configName.trim().length === 0) {
    return null;
  }

  return configName;
}

export function normalizeMetadataProfileSelection(
  databaseId: number | null,
  profileName: string | null
): { databaseId: number | null; profileName: string | null } {
  const normalizedProfileName = normalizeMetadataProfileConfigName(profileName);

  if (databaseId === null && normalizedProfileName === null) {
    return { databaseId: null, profileName: null };
  }

  if (databaseId === null || normalizedProfileName === null) {
    throw new Error('Invalid metadata profile selection: database_id and profile_name must be set together');
  }

  return {
    databaseId,
    profileName: normalizedProfileName,
  };
}

export function normalizeMediaManagementSelection(
  section: MediaManagementSection,
  databaseId: number | null,
  configName: string | null
): NormalizedMediaManagementSelection {
  const sectionConfig = MEDIA_MANAGEMENT_SECTION_CONFIG[section];
  const normalizedConfigName = normalizeSelectionConfigName(configName);

  if (databaseId === null && normalizedConfigName === null) {
    return { databaseId: null, configName: null };
  }

  if (databaseId === null || normalizedConfigName === null) {
    throw new Error(
      `Invalid media management selection for ${sectionConfig.label}: database_id and config_name must be set together`
    );
  }

  return {
    databaseId,
    configName: normalizedConfigName,
  };
}

export function normalizeMediaManagementSyncData(data: MediaManagementSyncData): MediaManagementSyncData {
  const naming = normalizeMediaManagementSelection('naming', data.namingDatabaseId, data.namingConfigName);
  const qualityDefinitions = normalizeMediaManagementSelection(
    'qualityDefinitions',
    data.qualityDefinitionsDatabaseId,
    data.qualityDefinitionsConfigName
  );
  const mediaSettings = normalizeMediaManagementSelection(
    'mediaSettings',
    data.mediaSettingsDatabaseId,
    data.mediaSettingsConfigName
  );

  return {
    namingDatabaseId: naming.databaseId,
    namingConfigName: naming.configName,
    qualityDefinitionsDatabaseId: qualityDefinitions.databaseId,
    qualityDefinitionsConfigName: qualityDefinitions.configName,
    mediaSettingsDatabaseId: mediaSettings.databaseId,
    mediaSettingsConfigName: mediaSettings.configName,
    trigger: data.trigger,
    cron: data.cron,
    nextRunAt: data.nextRunAt ?? null,
  };
}

export function validateMetadataProfileSyncScope(instanceId: number): void {
  const row = db.queryFirst<{ type: string }>('SELECT type FROM arr_instances WHERE id = ?', instanceId);
  if (!row) {
    throw new Error(`Instance not found: ${instanceId}`);
  }

  if (row.type !== 'lidarr') {
    throw new Error('metadata profile sync is supported only for lidarr instances');
  }
}

export function validateRenameNames(oldName: string, newName: string): void {
  if (!oldName.trim()) {
    throw new Error('oldName is required for media management config rename propagation');
  }

  if (!newName.trim()) {
    throw new Error('newName is required for media management config rename propagation');
  }
}

export function validateMetadataProfileRenameNames(oldName: string, newName: string): void {
  if (!oldName.trim()) {
    throw new Error('oldName is required for metadata profile config rename propagation');
  }

  if (!newName.trim()) {
    throw new Error('newName is required for metadata profile config rename propagation');
  }
}

export function findMetadataProfileSyncRows(
  oldName: string,
  scope: MetadataProfileRenameScope
): ArrSyncMetadataProfileMatchRow[] {
  const conditions: string[] = ['amp.profile_name = ?'];
  const params: Array<number | string> = [oldName];

  if (scope.instanceId !== undefined) {
    conditions.push('amp.instance_id = ?');
    params.push(scope.instanceId);
  }

  if (scope.arrType !== undefined) {
    conditions.push('ai.type = ?');
    params.push(scope.arrType);
  }

  if (scope.databaseId !== undefined) {
    conditions.push('amp.database_id = ?');
    params.push(scope.databaseId);
  }

  const query = `
		SELECT amp.instance_id, ai.type AS instance_type, amp.database_id AS database_id
		FROM arr_sync_metadata_profiles_config amp
		JOIN arr_instances ai ON ai.id = amp.instance_id
		WHERE ${conditions.join(' AND ')}
		ORDER BY amp.instance_id
	`;

  return db.query<ArrSyncMetadataProfileMatchRow>(query, ...params);
}

export function updateMetadataProfileConfigName(
  oldName: string,
  newName: string,
  scope: MetadataProfileRenameScope = {}
): number {
  validateMetadataProfileRenameNames(oldName, newName);
  if (oldName === newName) {
    return 0;
  }

  const matches = findMetadataProfileSyncRows(oldName, scope);

  if (matches.length === 0) {
    return 0;
  }

  const instanceIds = matches.map((row) => row.instance_id);
  const placeholders = instanceIds.map(() => '?').join(', ');
  return db.execute(
    `UPDATE arr_sync_metadata_profiles_config
		   SET profile_name = ?
		   WHERE instance_id IN (${placeholders}) AND profile_name = ?`,
    newName,
    ...instanceIds,
    oldName
  );
}

export function findMediaManagementSyncRows(
  section: MediaManagementSection,
  oldName: string,
  scope: MediaManagementRenameScope
): ArrSyncMediaManagementMatchRow[] {
  const sectionConfig = MEDIA_MANAGEMENT_SECTION_CONFIG[section];
  const conditions: string[] = [`asm.${sectionConfig.nameColumn} = ?`];
  const params: Array<number | string> = [oldName];

  if (scope.instanceId !== undefined) {
    conditions.push('asm.instance_id = ?');
    params.push(scope.instanceId);
  }

  if (scope.arrType) {
    conditions.push('ai.type = ?');
    params.push(scope.arrType);
  }

  if (scope.databaseId !== undefined) {
    conditions.push(`asm.${sectionConfig.databaseColumn} = ?`);
    params.push(scope.databaseId);
  }

  const query = `
		SELECT asm.instance_id, ai.type AS instance_type, asm.${sectionConfig.databaseColumn} AS database_id
		FROM arr_sync_media_management asm
		JOIN arr_instances ai ON ai.id = asm.instance_id
		WHERE ${conditions.join(' AND ')}
		ORDER BY asm.instance_id
	`;

  return db.query<ArrSyncMediaManagementMatchRow>(query, ...params);
}

export function updateMediaManagementSectionConfigName(
  section: MediaManagementSection,
  oldName: string,
  newName: string,
  scope: MediaManagementRenameScope = {}
): number {
  validateRenameNames(oldName, newName);
  if (oldName === newName) {
    return 0;
  }

  const sectionConfig = MEDIA_MANAGEMENT_SECTION_CONFIG[section];
  const matches = findMediaManagementSyncRows(section, oldName, scope);

  if (matches.length === 0) {
    return 0;
  }

  const instanceIds = matches.map((row) => row.instance_id);
  const placeholders = instanceIds.map(() => '?').join(', ');
  return db.execute(
    `UPDATE arr_sync_media_management
		   SET ${sectionConfig.nameColumn} = ?
		   WHERE instance_id IN (${placeholders}) AND ${sectionConfig.nameColumn} = ?`,
    newName,
    ...instanceIds,
    oldName
  );
}
