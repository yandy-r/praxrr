import { error, redirect, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase, getEditPageOverride } from '#pcd/index.ts';
import * as delayProfileQueries from '#pcd/entities/delayProfiles/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import type { PreferredProtocol } from '#shared/pcd/display.ts';
import { logger } from '#logger/logger.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { loadSectionModes } from '#lib/server/disclosure/loadSectionModes.ts';
import { DP_BYPASS_CONDITIONS } from '#shared/disclosure/sectionKeys.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: ServerLoad = async ({ params, locals }) => {
  const { databaseId, name } = params;

  if (!databaseId || !name) {
    throw error(400, 'Missing parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const currentDatabase = pcdManager.getById(currentDatabaseId);
  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const decodedName = name;
  const delayProfile = await delayProfileQueries.getByName(cache, decodedName);
  if (!delayProfile) {
    throw error(404, 'Delay profile not found');
  }

  const delayProfileSectionModes = loadSectionModes(locals.user?.id, [DP_BYPASS_CONDITIONS]);

  return {
    currentDatabase,
    delayProfile,
    localOverride: getEditPageOverride(currentDatabaseId, 'delayProfile', undefined, delayProfile.name),
    canWriteToBase: canWriteToBase(currentDatabaseId),
    delayProfileSectionModes,
  };
};

export const actions: Actions = {
  update: async ({ request, params }) => {
    const { databaseId, name: paramName } = params;

    if (!databaseId || !paramName) {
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

    const decodedName = paramName;
    const current = await delayProfileQueries.getByName(cache, decodedName);
    if (!current) {
      return fail(404, { error: 'Delay profile not found' });
    }

    const formData = await request.formData();

    const name = formData.get('name') as string;
    const preferredProtocol = formData.get('preferredProtocol') as PreferredProtocol;
    const usenetDelay = parseInt(formData.get('usenetDelay') as string, 10) || 0;
    const torrentDelay = parseInt(formData.get('torrentDelay') as string, 10) || 0;
    const bypassIfHighestQuality = formData.get('bypassIfHighestQuality') === 'true';
    const bypassIfAboveCfScore = formData.get('bypassIfAboveCfScore') === 'true';
    const minimumCfScore = parseInt(formData.get('minimumCfScore') as string, 10) || 0;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (!name?.trim()) {
      return fail(400, { error: 'Name is required' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let result;
    try {
      result = await delayProfileQueries.update({
        databaseId: currentDatabaseId,
        cache,
        layer,
        current,
        input: {
          name: name.trim(),
          preferredProtocol,
          usenetDelay,
          torrentDelay,
          bypassIfHighestQuality,
          bypassIfAboveCfScore,
          minimumCfScore,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update delay profile';
      if (message.includes('already exists')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update delay profile',
        source: 'delay-profiles/[databaseId]/[name]',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update delay profile',
        source: 'delay-profiles/[databaseId]/[name]',
      });
    }

    const newName = name.trim();
    if (newName !== current.name) {
      // The PCD rename is already committed; a selection-propagation failure must not surface as a 500.
      try {
        arrSyncQueries.updateDelayProfileName(currentDatabaseId, current.name, newName);
      } catch (err) {
        await logger.error('Failed to propagate delay profile rename to sync selections', {
          source: 'DelayProfileEdit',
          meta: { databaseId: currentDatabaseId, oldName: current.name, newName, error: err },
        });
      }
    }

    throw redirect(303, `/delay-profiles/${databaseId}`);
  },

  delete: async ({ request, params }) => {
    const { databaseId, name: paramName } = params;

    if (!databaseId || !paramName) {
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

    const decodedName = paramName;
    const current = await delayProfileQueries.getByName(cache, decodedName);
    if (!current) {
      return fail(404, { error: 'Delay profile not found' });
    }

    const formData = await request.formData();
    const layerFromForm = formData.get('layer');
    const layerResult = parseOperationLayer(layerFromForm);
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    await logger.debug('Delete action received', {
      source: 'DelayProfileDelete',
      meta: {
        profileName: current.name,
        layerFromForm,
        layerUsed: layer,
      },
    });

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const result = await delayProfileQueries.remove({
      databaseId: currentDatabaseId,
      cache,
      layer,
      current,
    });

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to delete delay profile',
        source: 'delay-profiles/[databaseId]/[name]',
      });
    }

    throw redirect(303, `/delay-profiles/${databaseId}`);
  },
};
