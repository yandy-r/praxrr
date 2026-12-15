/**
 * Arr sync config queries: per-section get/save, full sync data, config renames and database
 * reference removal.
 */

import { db } from '../db.ts';
import {
  normalizeTrigger,
  InvalidProfileSelectionError,
  normalizeProfileSelections,
  type SyncConfig,
  type QualityProfilesSyncData,
  type DelayProfilesSyncData,
  type MediaManagementSyncData,
  type MetadataProfilesSyncData,
} from './arrSyncTypes.ts';
import {
  type ProfileSelectionRow,
  type ConfigRow,
  type DelayProfileConfigRow,
  type MetadataProfileConfigRow,
  type MediaManagementRow,
  type MediaManagementRenameScope,
  type MetadataProfileRenameScope,
  normalizeMetadataProfileSelection,
  normalizeMediaManagementSyncData,
  validateMetadataProfileSyncScope,
  updateMetadataProfileConfigName,
  updateMediaManagementSectionConfigName,
} from './arrSyncSelectionHelpers.ts';

export const arrSyncConfigQueries = {
  getQualityProfilesSync(instanceId: number): QualityProfilesSyncData {
    const selectionRows = db.query<ProfileSelectionRow>(
      'SELECT * FROM arr_sync_quality_profiles WHERE instance_id = ?',
      instanceId
    );

    const configRow = db.queryFirst<ConfigRow>(
      'SELECT * FROM arr_sync_quality_profiles_config WHERE instance_id = ?',
      instanceId
    );

    return {
      selections: selectionRows.map((row) => ({
        databaseId: row.database_id,
        profileName: row.profile_name,
      })),
      config: {
        trigger: normalizeTrigger(configRow?.trigger),
        cron: configRow?.cron ?? null,
        lastSyncedAt: configRow?.last_synced_at ?? null,
      },
    };
  },

  /**
   * Atomically replace an instance's quality profile selections and config.
   * Selections are validated and deduped before any write.
   */
  saveQualityProfilesSync(instanceId: number, selections: readonly unknown[], config: SyncConfig): number {
    const normalized = normalizeProfileSelections(selections);

    db.beginTransaction();
    try {
      for (const databaseId of new Set(normalized.map((sel) => sel.databaseId))) {
        if (!db.queryFirst('SELECT 1 FROM database_instances WHERE id = ?', databaseId)) {
          throw new InvalidProfileSelectionError(`Database ${databaseId} does not exist`);
        }
      }

      db.execute('DELETE FROM arr_sync_quality_profiles WHERE instance_id = ?', instanceId);

      for (const sel of normalized) {
        db.execute(
          'INSERT INTO arr_sync_quality_profiles (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
          instanceId,
          sel.databaseId,
          sel.profileName
        );
      }

      db.execute(
        `INSERT INTO arr_sync_quality_profiles_config (instance_id, trigger, cron, next_run_at)
			 VALUES (?, ?, ?, ?)
			 ON CONFLICT(instance_id) DO UPDATE SET trigger = ?, cron = ?, next_run_at = ?, last_synced_at = NULL`,
        instanceId,
        config.trigger,
        config.cron,
        config.nextRunAt ?? null,
        config.trigger,
        config.cron,
        config.nextRunAt ?? null
      );

      db.commit();
      return normalized.length;
    } catch (error) {
      db.rollback();
      throw error;
    }
  },

  getDelayProfilesSync(instanceId: number): DelayProfilesSyncData {
    const row = db.queryFirst<DelayProfileConfigRow>(
      'SELECT * FROM arr_sync_delay_profiles_config WHERE instance_id = ?',
      instanceId
    );

    return {
      databaseId: row?.database_id ?? null,
      profileName: row?.profile_name ?? null,
      trigger: normalizeTrigger(row?.trigger),
      cron: row?.cron ?? null,
      lastSyncedAt: row?.last_synced_at ?? null,
    };
  },

  saveDelayProfilesSync(instanceId: number, data: DelayProfilesSyncData): void {
    db.execute(
      `INSERT INTO arr_sync_delay_profiles_config
			 (instance_id, database_id, profile_name, trigger, cron, next_run_at)
			 VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT(instance_id) DO UPDATE SET
			 database_id = ?,
			 profile_name = ?,
			 trigger = ?,
			 cron = ?,
			 next_run_at = ?,
			 last_synced_at = NULL`,
      instanceId,
      data.databaseId,
      data.profileName,
      data.trigger,
      data.cron,
      data.nextRunAt ?? null,
      data.databaseId,
      data.profileName,
      data.trigger,
      data.cron,
      data.nextRunAt ?? null
    );
  },

  getMetadataProfilesSync(instanceId: number): MetadataProfilesSyncData {
    const row = db.queryFirst<MetadataProfileConfigRow>(
      `SELECT mp.instance_id, mp.database_id, mp.profile_name, mp.trigger, mp.cron, mp.next_run_at, mp.sync_status, mp.last_synced_at
			 FROM arr_sync_metadata_profiles_config mp
			 JOIN arr_instances ai ON ai.id = mp.instance_id
			 WHERE mp.instance_id = ? AND ai.type = 'lidarr'`,
      instanceId
    );

    return {
      databaseId: row?.database_id ?? null,
      profileName: row?.profile_name ?? null,
      trigger: normalizeTrigger(row?.trigger),
      cron: row?.cron ?? null,
      lastSyncedAt: row?.last_synced_at ?? null,
    };
  },

  saveMetadataProfilesSync(instanceId: number, data: MetadataProfilesSyncData): void {
    validateMetadataProfileSyncScope(instanceId);
    const normalized = normalizeMetadataProfileSelection(data.databaseId, data.profileName);

    db.execute(
      `INSERT INTO arr_sync_metadata_profiles_config
			 (instance_id, database_id, profile_name, trigger, cron, next_run_at)
			 VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT(instance_id) DO UPDATE SET
			 database_id = ?,
			 profile_name = ?,
			 trigger = ?,
			 cron = ?,
			 next_run_at = ?,
			 last_synced_at = NULL`,
      instanceId,
      normalized.databaseId,
      normalized.profileName,
      data.trigger,
      data.cron,
      data.nextRunAt ?? null,
      normalized.databaseId,
      normalized.profileName,
      data.trigger,
      data.cron,
      data.nextRunAt ?? null
    );
  },

  getMediaManagementSync(instanceId: number): MediaManagementSyncData {
    const row = db.queryFirst<MediaManagementRow>(
      'SELECT * FROM arr_sync_media_management WHERE instance_id = ?',
      instanceId
    );

    return {
      namingDatabaseId: row?.naming_database_id ?? null,
      namingConfigName: row?.naming_config_name ?? null,
      qualityDefinitionsDatabaseId: row?.quality_definitions_database_id ?? null,
      qualityDefinitionsConfigName: row?.quality_definitions_config_name ?? null,
      mediaSettingsDatabaseId: row?.media_settings_database_id ?? null,
      mediaSettingsConfigName: row?.media_settings_config_name ?? null,
      trigger: normalizeTrigger(row?.trigger),
      cron: row?.cron ?? null,
      lastSyncedAt: row?.last_synced_at ?? null,
    };
  },

  saveMediaManagementSync(instanceId: number, data: MediaManagementSyncData): void {
    const normalized = normalizeMediaManagementSyncData(data);

    db.execute(
      `INSERT INTO arr_sync_media_management
			 (instance_id, naming_database_id, naming_config_name, quality_definitions_database_id, quality_definitions_config_name, media_settings_database_id, media_settings_config_name, trigger, cron, next_run_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(instance_id) DO UPDATE SET
			 naming_database_id = ?,
			 naming_config_name = ?,
			 quality_definitions_database_id = ?,
			 quality_definitions_config_name = ?,
			 media_settings_database_id = ?,
			 media_settings_config_name = ?,
			 trigger = ?,
			 cron = ?,
			 next_run_at = ?,
			 last_synced_at = NULL`,
      instanceId,
      normalized.namingDatabaseId,
      normalized.namingConfigName,
      normalized.qualityDefinitionsDatabaseId,
      normalized.qualityDefinitionsConfigName,
      normalized.mediaSettingsDatabaseId,
      normalized.mediaSettingsConfigName,
      normalized.trigger,
      normalized.cron,
      normalized.nextRunAt ?? null,
      normalized.namingDatabaseId,
      normalized.namingConfigName,
      normalized.qualityDefinitionsDatabaseId,
      normalized.qualityDefinitionsConfigName,
      normalized.mediaSettingsDatabaseId,
      normalized.mediaSettingsConfigName,
      normalized.trigger,
      normalized.cron,
      normalized.nextRunAt ?? null
    );
  },

  getFullSyncData(instanceId: number) {
    return {
      qualityProfiles: this.getQualityProfilesSync(instanceId),
      delayProfiles: this.getDelayProfilesSync(instanceId),
      mediaManagement: this.getMediaManagementSync(instanceId),
      metadataProfiles: this.getMetadataProfilesSync(instanceId),
    };
  },

  /** Distinct quality profile names any instance selects from `databaseId`. */
  listSelectedQualityProfileNames(databaseId: number): string[] {
    return db
      .query<{ profile_name: string }>(
        'SELECT DISTINCT profile_name FROM arr_sync_quality_profiles WHERE database_id = ? ORDER BY profile_name',
        databaseId
      )
      .map((row) => row.profile_name);
  },

  /** Distinct delay profile names any instance selects from `databaseId`. */
  listSelectedDelayProfileNames(databaseId: number): string[] {
    return db
      .query<{ profile_name: string }>(
        `SELECT DISTINCT profile_name FROM arr_sync_delay_profiles_config
			 WHERE database_id = ? AND profile_name IS NOT NULL ORDER BY profile_name`,
        databaseId
      )
      .map((row) => row.profile_name);
  },

  /**
   * Apply several quality profile renames of one database at once. Every rename reads the original
   * names, so chains (A to B, B to C) and swaps keep selections apart.
   */
  renameSelectedQualityProfiles(databaseId: number, renames: ReadonlyMap<string, string>): number {
    db.beginTransaction();
    try {
      const rows = db
        .query<{ instance_id: number; profile_name: string }>(
          'SELECT instance_id, profile_name FROM arr_sync_quality_profiles WHERE database_id = ?',
          databaseId
        )
        .filter((row) => renames.has(row.profile_name));
      for (const row of rows) {
        db.execute(
          'DELETE FROM arr_sync_quality_profiles WHERE instance_id = ? AND database_id = ? AND profile_name = ?',
          row.instance_id,
          databaseId,
          row.profile_name
        );
      }
      for (const row of rows) {
        db.execute(
          'INSERT OR IGNORE INTO arr_sync_quality_profiles (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
          row.instance_id,
          databaseId,
          renames.get(row.profile_name)!
        );
      }
      db.commit();
      return rows.length;
    } catch (error) {
      db.rollback();
      throw error;
    }
  },

  /** Delay profile counterpart of `renameSelectedQualityProfiles`. */
  renameSelectedDelayProfiles(databaseId: number, renames: ReadonlyMap<string, string>): number {
    db.beginTransaction();
    try {
      const rows = db
        .query<{ instance_id: number; profile_name: string | null }>(
          'SELECT instance_id, profile_name FROM arr_sync_delay_profiles_config WHERE database_id = ?',
          databaseId
        )
        .filter((row) => row.profile_name !== null && renames.has(row.profile_name));
      for (const row of rows) {
        db.execute(
          'UPDATE arr_sync_delay_profiles_config SET profile_name = ? WHERE instance_id = ?',
          renames.get(row.profile_name!)!,
          row.instance_id
        );
      }
      db.commit();
      return rows.length;
    } catch (error) {
      db.rollback();
      throw error;
    }
  },

  /**
   * Propagate a quality profile rename to sync selections of the owning database only.
   * Instances that already select `newName` in that database are merged (old row dropped).
   */
  updateQualityProfileName(databaseId: number, oldName: string, newName: string): number {
    if (oldName === newName) return 0;

    db.beginTransaction();
    try {
      const renamed = db.execute(
        'UPDATE OR IGNORE arr_sync_quality_profiles SET profile_name = ? WHERE database_id = ? AND profile_name = ?',
        newName,
        databaseId,
        oldName
      );
      const merged = db.execute(
        'DELETE FROM arr_sync_quality_profiles WHERE database_id = ? AND profile_name = ?',
        databaseId,
        oldName
      );
      db.commit();
      return renamed + merged;
    } catch (error) {
      db.rollback();
      throw error;
    }
  },

  updateDelayProfileName(databaseId: number, oldName: string, newName: string): number {
    return db.execute(
      'UPDATE arr_sync_delay_profiles_config SET profile_name = ? WHERE database_id = ? AND profile_name = ?',
      newName,
      databaseId,
      oldName
    );
  },

  /**
   * Update config name references when a media management config is renamed
   */
  updateNamingConfigName(oldName: string, newName: string, scope: MediaManagementRenameScope = {}): number {
    return updateMediaManagementSectionConfigName('naming', oldName, newName, scope);
  },

  updateQualityDefinitionsConfigName(oldName: string, newName: string, scope: MediaManagementRenameScope = {}): number {
    return updateMediaManagementSectionConfigName('qualityDefinitions', oldName, newName, scope);
  },

  updateMediaSettingsConfigName(oldName: string, newName: string, scope: MediaManagementRenameScope = {}): number {
    return updateMediaManagementSectionConfigName('mediaSettings', oldName, newName, scope);
  },

  updateMetadataProfileName(oldName: string, newName: string, scope: MetadataProfileRenameScope = {}): number {
    return updateMetadataProfileConfigName(oldName, newName, scope);
  },
};
