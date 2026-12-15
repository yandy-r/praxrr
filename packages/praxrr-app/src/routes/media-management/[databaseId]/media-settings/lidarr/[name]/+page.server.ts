import { error, redirect, fail } from '@sveltejs/kit';
import type { Actions, ServerLoad } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import { getLidarrByName } from '#pcd/entities/mediaManagement/media-settings/read.ts';
import { updateLidarrMediaSettings } from '#pcd/entities/mediaManagement/media-settings/update.ts';
import { removeLidarrMediaSettings } from '#pcd/entities/mediaManagement/media-settings/index.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { resolveByRouteName } from '../../../resolveByRouteName.ts';
import type { PropersRepacks } from '#shared/pcd/mediaManagement.ts';
import { loadSectionModes } from '#lib/server/disclosure/loadSectionModes.ts';
import { MEDIA_SETTINGS_KEYS } from '#shared/disclosure/sectionKeys.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: ServerLoad = async ({ params, parent, locals }) => {
  const { databaseId, name } = params;

  if (!databaseId || !name) {
    throw error(400, 'Missing parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const resolved = await resolveByRouteName(cache, name, getLidarrByName);
  if (!resolved) {
    throw error(404, 'Media settings config not found');
  }

  const parentData = await parent();
  const mediaSettingsSectionModes = loadSectionModes(locals.user?.id, MEDIA_SETTINGS_KEYS);

  return {
    mediaSettingsConfig: resolved.config,
    canWriteToBase: parentData.canWriteToBase,
    mediaSettingsSectionModes,
  };
};

export const actions: Actions = {
  update: async ({ request, params }) => {
    const { databaseId, name } = params;

    if (!databaseId || !name) {
      return fail(400, { error: 'Missing parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const resolved = await resolveByRouteName(cache, name, getLidarrByName);
    if (!resolved) {
      return fail(404, { error: 'Media settings config not found' });
    }
    const current = resolved.config;
    const resolvedName = resolved.resolvedName;

    const formData = await request.formData();
    const newName = formData.get('name') as string;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (!newName?.trim()) {
      return fail(400, { error: 'Name is required' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const propersRepacks = formData.get('propersRepacks') as PropersRepacks;
    const enableMediaInfo = formData.get('enableMediaInfo') === 'true';

    let result;
    try {
      result = await updateLidarrMediaSettings({
        databaseId: currentDatabaseId,
        cache,
        layer,
        current,
        input: {
          name: newName.trim(),
          propersRepacks: propersRepacks || 'doNotPrefer',
          enableMediaInfo,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update media settings config';
      if (message.includes('already exists')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update media settings config',
        source: 'media-management/[databaseId]/media-settings/lidarr/[name]',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update media settings config',
        source: 'media-management/[databaseId]/media-settings/lidarr/[name]',
      });
    }

    if (newName.trim() !== resolvedName) {
      arrSyncQueries.updateMediaSettingsConfigName(resolvedName, newName.trim(), {
        arrType: 'lidarr',
        databaseId: currentDatabaseId,
      });
    }

    throw redirect(303, `/media-management/${databaseId}/media-settings`);
  },

  delete: async ({ request, params }) => {
    const { databaseId, name } = params;

    if (!databaseId || !name) {
      return fail(400, { error: 'Missing parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const resolved = await resolveByRouteName(cache, name, getLidarrByName);
    if (!resolved) {
      return fail(404, { error: 'Media settings config not found' });
    }
    const current = resolved.config;

    const formData = await request.formData();
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const result = await removeLidarrMediaSettings({
      databaseId: currentDatabaseId,
      cache,
      layer,
      current,
    });

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to delete media settings config',
        source: 'media-management/[databaseId]/media-settings/lidarr/[name]',
      });
    }

    throw redirect(303, `/media-management/${databaseId}/media-settings`);
  },
};
