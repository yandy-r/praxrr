import { fail } from '@sveltejs/kit';
import type { Actions } from '@sveltejs/kit';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrSyncQueries, InvalidProfileSelectionError, type SyncTrigger } from '$db/queries/arrSync.ts';
import { logger } from '$logger/logger.ts';
import { calculateNextRun } from '$lib/server/sync/utils.ts';
import { scheduleArrSyncForInstance } from '$lib/server/jobs/init.ts';
import { METADATA_PROFILE_UNSUPPORTED_ERROR, supportsMetadataProfiles } from './syncSectionStatus.server.ts';

const SAVE_METADATA_PROFILES_FAILED_ERROR =
  'Failed to save metadata profiles sync config. Check the server logs for details.';

export const configActions = {
  saveQualityProfiles: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    const formData = await request.formData();
    const selectionsJson = formData.get('selections') as string;
    const trigger = formData.get('trigger') as SyncTrigger;
    const cron = formData.get('cron') as string | null;

    let rawSelections: unknown;
    try {
      rawSelections = JSON.parse(selectionsJson || '[]');
    } catch {
      return fail(400, { error: 'Invalid quality profile selections payload' });
    }
    if (!Array.isArray(rawSelections)) {
      return fail(400, { error: 'Quality profile selections must be an array' });
    }

    try {
      const effectiveTrigger = trigger || 'manual';
      const effectiveCron = cron || null;
      const profileCount = arrSyncQueries.saveQualityProfilesSync(id, rawSelections, {
        trigger: effectiveTrigger,
        cron: effectiveCron,
        nextRunAt: effectiveTrigger === 'schedule' ? calculateNextRun(effectiveCron) : null,
      });

      await logger.info(`Quality profiles sync config saved for "${instance?.name}"`, {
        source: 'sync',
        meta: { instanceId: id, profileCount, trigger },
      });

      scheduleArrSyncForInstance(id);

      return { success: true };
    } catch (e) {
      if (e instanceof InvalidProfileSelectionError) {
        return fail(400, { error: e.message });
      }
      await logger.error('Failed to save quality profiles sync config', {
        source: 'sync',
        meta: { instanceId: id, error: e },
      });
      return fail(500, { error: 'Failed to save quality profiles sync config. Check the server logs for details.' });
    }
  },

  saveDelayProfiles: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    const formData = await request.formData();
    const databaseId = formData.get('databaseId') as string | null;
    const profileName = formData.get('profileName') as string | null;
    const trigger = formData.get('trigger') as SyncTrigger;
    const cron = formData.get('cron') as string | null;

    try {
      const effectiveTrigger = trigger || 'manual';
      const effectiveCron = cron || null;
      arrSyncQueries.saveDelayProfilesSync(id, {
        databaseId: databaseId ? parseInt(databaseId, 10) : null,
        profileName: profileName || null,
        trigger: effectiveTrigger,
        cron: effectiveCron,
        nextRunAt: effectiveTrigger === 'schedule' ? calculateNextRun(effectiveCron) : null,
      });

      await logger.info(`Delay profile sync config saved for "${instance?.name}"`, {
        source: 'sync',
        meta: { instanceId: id, databaseId, profileName, trigger },
      });

      scheduleArrSyncForInstance(id);

      return { success: true };
    } catch (e) {
      await logger.error('Failed to save delay profile sync config', {
        source: 'sync',
        meta: { instanceId: id, error: e },
      });
      return fail(500, { error: 'Failed to save delay profile sync config. Check the server logs for details.' });
    }
  },

  saveMediaManagement: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    const formData = await request.formData();
    const namingDatabaseId = formData.get('namingDatabaseId') as string | null;
    const namingConfigName = formData.get('namingConfigName') as string | null;
    const qualityDefinitionsDatabaseId = formData.get('qualityDefinitionsDatabaseId') as string | null;
    const qualityDefinitionsConfigName = formData.get('qualityDefinitionsConfigName') as string | null;
    const mediaSettingsDatabaseId = formData.get('mediaSettingsDatabaseId') as string | null;
    const mediaSettingsConfigName = formData.get('mediaSettingsConfigName') as string | null;
    const trigger = formData.get('trigger') as SyncTrigger;
    const cron = formData.get('cron') as string | null;

    try {
      const effectiveTrigger = trigger || 'manual';
      const effectiveCron = cron || null;
      arrSyncQueries.saveMediaManagementSync(id, {
        namingDatabaseId: namingDatabaseId ? parseInt(namingDatabaseId, 10) : null,
        namingConfigName: namingConfigName || null,
        qualityDefinitionsDatabaseId: qualityDefinitionsDatabaseId ? parseInt(qualityDefinitionsDatabaseId, 10) : null,
        qualityDefinitionsConfigName: qualityDefinitionsConfigName || null,
        mediaSettingsDatabaseId: mediaSettingsDatabaseId ? parseInt(mediaSettingsDatabaseId, 10) : null,
        mediaSettingsConfigName: mediaSettingsConfigName || null,
        trigger: effectiveTrigger,
        cron: effectiveCron,
        nextRunAt: effectiveTrigger === 'schedule' ? calculateNextRun(effectiveCron) : null,
      });

      await logger.info(`Media management sync config saved for "${instance?.name}"`, {
        source: 'sync',
        meta: { instanceId: id, trigger },
      });

      scheduleArrSyncForInstance(id);

      return { success: true };
    } catch (e) {
      await logger.error('Failed to save media management sync config', {
        source: 'sync',
        meta: { instanceId: id, error: e },
      });
      return fail(500, { error: 'Failed to save media management sync config. Check the server logs for details.' });
    }
  },

  saveMetadataProfiles: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }
    if (!supportsMetadataProfiles(instance.type)) {
      return fail(400, { error: METADATA_PROFILE_UNSUPPORTED_ERROR });
    }

    const formData = await request.formData();
    const databaseId = formData.get('databaseId') as string | null;
    const profileName = formData.get('profileName') as string | null;
    const trigger = formData.get('trigger') as SyncTrigger;
    const cron = formData.get('cron') as string | null;

    try {
      const effectiveTrigger = trigger || 'manual';
      const effectiveCron = cron || null;
      arrSyncQueries.saveMetadataProfilesSync(id, {
        databaseId: databaseId ? parseInt(databaseId, 10) : null,
        profileName: profileName || null,
        trigger: effectiveTrigger,
        cron: effectiveCron,
        nextRunAt: effectiveTrigger === 'schedule' ? calculateNextRun(effectiveCron) : null,
      });

      await logger.info(`Metadata profiles sync config saved for "${instance?.name}"`, {
        source: 'sync',
        meta: { instanceId: id, databaseId, profileName, trigger },
      });

      scheduleArrSyncForInstance(id);

      return { success: true };
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      await logger.error('Failed to save metadata profiles sync config', {
        source: 'sync',
        meta: { instanceId: id, error: errorMsg },
      });

      return fail(500, { error: SAVE_METADATA_PROFILES_FAILED_ERROR });
    }
  },
} satisfies Actions;
