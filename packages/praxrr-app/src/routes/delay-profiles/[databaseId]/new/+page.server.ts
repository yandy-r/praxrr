import { error, redirect, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import * as delayProfileQueries from '#pcd/entities/delayProfiles/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import type { PreferredProtocol } from '#shared/pcd/display.ts';
import { logger } from '#logger/logger.ts';
import { loadSectionModes } from '#lib/server/disclosure/loadSectionModes.ts';
import { DP_BYPASS_CONDITIONS } from '#shared/disclosure/sectionKeys.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: ServerLoad = ({ params, locals }) => {
  const { databaseId } = params;

  if (!databaseId) {
    throw error(400, 'Missing database ID');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const currentDatabase = pcdManager.getById(currentDatabaseId);
  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const delayProfileSectionModes = loadSectionModes(locals.user?.id, [DP_BYPASS_CONDITIONS]);

  return {
    currentDatabase,
    canWriteToBase: canWriteToBase(currentDatabaseId),
    delayProfileSectionModes,
  };
};

export const actions: Actions = {
  default: async ({ request, params }) => {
    const { databaseId } = params;

    if (!databaseId) {
      return fail(400, { error: 'Missing database ID' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const formData = await request.formData();

    const name = formData.get('name') as string;
    const preferredProtocol = formData.get('preferredProtocol') as PreferredProtocol;
    const usenetDelay = parseInt(formData.get('usenetDelay') as string, 10) || 0;
    const torrentDelay = parseInt(formData.get('torrentDelay') as string, 10) || 0;
    const bypassIfHighestQuality = formData.get('bypassIfHighestQuality') === 'true';
    const bypassIfAboveCfScore = formData.get('bypassIfAboveCfScore') === 'true';
    const minimumCfScore = parseInt(formData.get('minimumCfScore') as string, 10) || 0;
    const layerFromForm = formData.get('layer');
    const layerResult = parseOperationLayer(layerFromForm);
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    await logger.debug('Create action received', {
      source: 'DelayProfileCreate',
      meta: {
        profileName: name,
        layerFromForm,
        layerUsed: layer,
      },
    });

    if (!name?.trim()) {
      return fail(400, { error: 'Name is required' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let result;
    try {
      result = await delayProfileQueries.create({
        databaseId: currentDatabaseId,
        cache,
        layer,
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
      const message = err instanceof Error ? err.message : 'Failed to create delay profile';
      if (message.includes('already exists')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to create delay profile',
        source: 'delay-profiles/[databaseId]/new',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to create delay profile',
        source: 'delay-profiles/[databaseId]/new',
      });
    }

    throw redirect(303, `/delay-profiles/${databaseId}`);
  },
};
